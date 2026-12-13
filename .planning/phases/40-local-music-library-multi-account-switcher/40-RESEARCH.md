# Phase 40: Local Music Library & Multi-Account Switcher - Research

**Researched:** 2026-12-13
**Domain:** Pure-stdlib MP3/FLAC metadata parsing, PipeWire local audio subprocess playback, isolated multi-account OAuth profile management, SQLite WAL namespacing, and Deckify RPC/UI integration
**Confidence:** HIGH

<user_constraints>
## User Constraints (from CONTEXT.md)

### Locked Decisions
- **D-01:** Play local MP3/FLAC files via a **local PipeWire subprocess player** with **mutual auto-pause** with Spotify (starting a local track pauses Spotify; starting Spotify pauses the local track). — **Reversibility:** costly — introduces a second playback backend coordinated with `PlaybackStateMachine` and Spotify controls.
- **D-02:** Full Deckify integration via **`PlaybackStateMachine`** (`NowPlayingTab`, `QuickAccessMenu`, `DeckifyOverlay`, MPRIS), previous/next within the active folder/list, and seeking when supported by the selected player binary (otherwise read-only progress bar).
- **D-03:** Automatic player binary detection on SteamOS (`mpv` → `ffplay` → `gst-launch-1.0` / `paplay`/`pw-play` fallback). If no decoder is available for a format, display a clear toast/error without crashing.
- **D-04:** Strictly **MP3 & FLAC** in Phase 40 using a **pure-stdlib** ID3v2/ID3v1 + FLAC Vorbis/PICTURE parser (no PyPI packages like `mutagen`). Fallback to filename/folder name when tags are missing; for cover art check embedded art first, then `folder.jpg` / `cover.jpg` / `cover.png` in the same directory.
- **D-05:** Auto-advance within the active folder/list respecting `shuffle` and `repeat` (`off` / `context` / `track`), without automatically resuming Spotify at the end of the local list.
- **D-06:** Route the local player through the same **`steamwebhelper`-safe PipeWire sink-input isolation** so Deckify's PipeWire Equalizer, game-ducking, and Sleep Timer fade-out apply automatically.
- **D-07:** On **suspend/wake** and **plugin unload**, save the local playback position in the existing suspend-bookmark and pause cleanly without auto-resuming on wake.
- **D-08:** **Lazy scan** on opening the tab plus a manual **Refresh** button, cached in **SQLite** with `mtime`/size validation so large libraries load instantly. Skip corrupt files and ignore symlinks resolving outside configured music directories.
- **D-09:** Dedicated Sidebar tab **`"Local"`** (`LocalMusicTab.tsx`), usable even when Spotify is offline or logged out.
- **D-10:** Scan **`~/Music`** and **`~/.local/share/Steam/steamapps/music/`** by default, plus a user-configurable list of extra folders in `Settings` (e.g. microSD card paths under `/run/media/...`).
- **D-11:** Group tracks via horizontal filter pills at the top: **`All Tracks` / `Albums` / `Artists` / `Folders`** (`flow-children="horizontal"`), plus a compact search bar with **no autofocus**.
- **D-12:** Show a clear **empty-state card** listing scanned folders, a **`"Scan / Refresh"`** button, and a button to jump directly to the folder settings in `Settings`.
- **D-13:** Reuse the existing **image cache proxy** (`IMAGE_CACHE_DIR` with LRU eviction) for extracted local covers, hashed on disk, capping individual embedded covers at **2 MB** (oversized embedded covers are skipped in favor of the placeholder).
- **D-14:** During local playback, Play/Pause/Prev/Next/Seek/Volume quick-chords work identically; **Like (`X` / chord)** is gracefully disabled with a short toast (`"Not available for local files"`); **Options (`Y`)** opens local actions (*Play Next*, *Reveal Path*, *Refresh Metadata*).
- **D-15:** **Hybrid isolation** — **Per profile:** OAuth tokens (`0o600`), profile metadata (`display_name`, avatar, optional local `nickname`), liked cache, recently played, pinned playlists, search history, playlist folders, stats, and SQLite namespace (including the offline mutation outbox). **Shared (device-level):** audio/EQ settings, game soundtracks, local music library, chords, language/theme. — **Reversibility:** one-way — changing the profile storage/namespace layout after release requires migrating existing user tokens, caches, and outbox rows.
- **D-16:** **Seamless automatic migration** of existing `tokens.json` into the first/active profile on startup (preserving `0o600` permissions and backup) so current users are never logged out. — **Reversibility:** costly — alters on-disk token layout referenced by `config.py` and `privacy.py`.
- **D-17:** Deduplicate by unique Spotify **`user_id`** (re-authorizing the same account updates the existing profile in place); cap at **5 profiles**.
- **D-18:** Profile removal is guarded by a **confirmation modal**; removing the active profile deletes that profile's tokens/caches and automatically switches to the next valid profile (or login screen if none remain).
- **D-19:** **Factory Reset** clears all profiles and caches; **`backup.py` / Diagnostics Zip** export shared settings only and **always redact all profile tokens** (no secrets in exports).
- **D-20:** Namespace the **offline mutation outbox** by `profile_id` so queued offline mutations stay tied to the right account and sync only when that profile is active and online.
- **D-21:** `StorageDashboardCard` continues to show **total usage per category**, adding a subtle **per-profile breakdown only when 2+ profiles exist** so single-account users see no extra clutter.
- **D-22:** Compact **profile dropdown in QAM** (shown when 2+ profiles exist, or with `+ Add Account`) plus a full **Accounts management card in `Settings > General`** (Base64-proxied avatar, Switch, Re-auth, Remove, optional local nickname).
- **D-23:** On profile switch: **pause current Spotify playback**, clear in-memory API/library caches, swap backend token & reset `PlaybackStateMachine`, and refresh UI state — without hard-killing `librespot`/`spotify_client` unless required for auth.
- **D-24:** Add extra accounts by reusing the existing **QR / OAuth PKCE flow** in an **`"Add Account"`** mode; commit the new profile atomically only after `/me` succeeds (existing active session stays untouched on cancel or error).
- **D-25:** Show a short toast (`"Switched to {name}"`) and disabled state while switching; display Spotify `display_name` with an optional user-editable local `nickname`.
- **D-26:** Add all new Phase 40 user-facing strings to **all 9 supported locales** via `TranslationKey` / `useTranslation()`.
- **D-27:** Add an isolated CDP verification module under `scripts/cdp-tests/` testing local music UI with temporary dummy MP3/FLAC fixtures in `/tmp` (cleaned up afterwards) and read-only multi-account checks without disturbing real user tokens.

### Agent's Discretion
- Exact SQLite table schema and indexes for local track metadata and per-profile namespacing.
- Exact `mpv` / `ffplay` / `gst-launch-1.0` IPC flags for pause/seek/position reporting.
- Exact visual styling of `LocalMusicTab.tsx` and the Accounts card using existing semantic CSS tokens (`--deckify-accent`, etc.).

### Deferred Ideas (OUT OF SCOPE)
None — discussion stayed within phase scope.
</user_constraints>

<phase_requirements>
## Phase Requirements

| ID | Description | Research Support |
|----|-------------|------------------|
| **LOCAL-01** | Local MP3/FLAC file library browser (`~/Music` & `~/.local/share/Steam/steamapps/music/`) with pure-stdlib ID3/FLAC metadata parser and Base64 cover-art proxy. | Pure-stdlib parser spec (ID3v2.2/2.3/2.4 + ID3v1 + Xing/Info/VBRI + FLAC STREAMINFO/VORBIS_COMMENT/PICTURE), 2 MB cover cap, symlink escape guard, SQLite `local_tracks` cache, `mpv`/`ffplay`/`gst-launch-1.0`/`pw-play`/`paplay` subprocess player with `steamwebhelper`-safe PipeWire sink-input routing, `PlaybackStateMachine` source arbitration, and `LocalMusicTab.tsx`. |
| **MULTI-01** | Multi-account Spotify profile switcher in `SettingsTab` and QAM with isolated tokens and per-profile caches. | `profiles.json` registry + `profiles/<profile_id>/tokens.json` (`0o600`), automatic `tokens.json` migration with `.migrated.bak`, `user_id` deduplication (max 5), SQLite schema v3 `profile_id` column on outbox/stats/offsets/bookmarks, `privacy.py` & `backup.py` updates, `oauth_server.py` `"add_account"` mode committed after `/me`, `AccountsCard.tsx` in `GeneralCategory.tsx`, and QAM profile dropdown. |
</phase_requirements>

## Project Constraints (from GEMINI.md)

- **Steam CEF CSP**: Direct external image URLs (`https://i.scdn.co/`) are blocked; ALL images (including profile avatars and local cover art) MUST go through the backend Base64 image proxy (`py_modules/integrations/images/proxy.py` + `DeckifyImage`).
- **Controller Spatial Navigation**: Every horizontal pill/button group MUST use `flow-children="horizontal"` (never `flow-children="row"`). Search inputs MUST have no `autoFocus`.
- **Environment Isolation**: Strip `LD_LIBRARY_PATH` (`os.environ.pop("LD_LIBRARY_PATH", None)` or `_build_deck_command`) before spawning any subprocess (`mpv`, `ffplay`, `gst-launch-1.0`, `pw-play`, `paplay`, `pactl`).
- **PipeWire UI Stream Isolation**: Always pass sink-input queries through `_is_denied_ui_stream()` so `steamwebhelper` / `Chromium` streams are never mutated or muted.
- **Decky Plugin Sandbox**: `main.py` runs with `__name__ == "_"`; always use `sys.modules.get(__name__)` or `sys.modules.get("main")` with fallback.
- **Pure-Stdlib Python**: No PyPI packages (`mutagen`, etc.) — everything parses via `struct`, `zlib`, `hashlib`, `sqlite3`, `json`, `os`, `pathlib`, `asyncio`.
- **No `bin/py_modules/`**: Never place duplicate module trees under `bin/`.
- **Live Verification**: Bundle & run `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` with a new `scripts/cdp-tests/20-phase40-local-multi.mjs` module.
- **Strict Quality Gates**: `ruff`, `mypy strict` on `py_modules/contracts.*` and `py_modules/core.*`, `vitest` >= 95% on `src/core/**` and `src/contracts/**`, `pytest --cov-fail-under=95`, `pnpm run codegen:check`, `pnpm run check:bundle`.

## Summary

Phase 40 adds two major capabilities to Deckify without introducing a single external npm or PyPI dependency: a **pure-stdlib Local Music Library** (`LOCAL-01`) and an **isolated Multi-Account Spotify Profile Switcher** (`MULTI-01`).

For `LOCAL-01`, the codebase already provides the core building blocks: `resolve_safe_cache_path` (`py_modules/core/paths.py:7-33`), `IMAGE_CACHE_DIR` with LRU eviction (`py_modules/integrations/images/proxy.py:15-96`), `StorageService` SQLite WAL (`py_modules/core/storage.py:64-260`), `PlaybackStateMachine` (`py_modules/domains/playback/fsm.py:46-298`), `SleepTimerManager` (`py_modules/features/sleep_timer.py`), and `steamwebhelper`-safe sink-input filtering (`py_modules/domains/audio/engine.py:75-250`). The new work is a pure-stdlib MP3/FLAC parser, a `LocalPlayerManager` subprocess wrapper (`mpv` JSON IPC over Unix socket -> `ffplay` -> `gst-launch-1.0` -> `pw-play`/`paplay`), an extension to `_SPOTIFY_SINK_ALLOWLIST` to include the local player's dedicated media/node name (e.g., `deckify_local_player`), mutual auto-pause wiring in `controls.py`, a `local_tracks` SQLite table (schema v3), and `LocalMusicTab.tsx` in the Sidebar (`ViewMode` + `ALL_MODES`).

For `MULTI-01`, `config.py` currently uses a single flat `TOKENS_FILE` (`py_modules/core/config.py:65`) and `StorageService` uses un-namespaced tables (`listening_stats_daily`, `lyrics_offsets`, `session_bookmarks`, `offline_mutation_outbox` in `py_modules/core/storage.py:148-228`). Introducing a `ProfileManager` in `py_modules/core/profiles.py` backed by `profiles.json` + `profiles/<profile_id>/tokens.json` (`0o600` via `atomic_write_json`), an idempotent migration from legacy `tokens.json` (preserving a `.migrated.bak` backup), and a SQLite schema v3 migration adding `profile_id TEXT NOT NULL DEFAULT 'default'` cleanly isolates per-profile data while keeping device-level settings shared. The existing `oauth_server.py` PKCE/QR flow can support an `"add_account"` flag that defers writing credentials until `/me` succeeds and deduplicates by Spotify `user_id` (max 5 profiles).

**Primary recommendation:** Implement backend storage/contracts first (schema v3 with `local_tracks` and `profile_id` namespacing, `profiles.py` + migration, pure-stdlib `metadata.py`), then `LocalPlayerManager` with `PlaybackStateMachine` source `"local_player"` and mutual auto-pause, then `oauth_server.py` add-account flow and RPCs aligned 1:1 with `RPC_SPECS`, and finally the frontend UI (`LocalMusicTab.tsx`, `AccountsCard.tsx`, QAM dropdown, `StorageDashboardCard` breakdown, 9-locale i18n, and `scripts/cdp-tests/20-phase40-local-multi.mjs`).

## Architectural Responsibility Map

| Capability | Primary Tier | Secondary Tier | Rationale |
|------------|-------------|----------------|-----------|
| MP3/FLAC scanning, ID3/Vorbis/PICTURE parsing, symlink guard | API / Backend (`py_modules/features/local_music/`) | Database / Storage (`StorageService`) | Host filesystem access and pure-stdlib binary parsing must run on backend; cached in SQLite `local_tracks`. |
| Local cover-art extraction & Base64 delivery | API / Backend (`py_modules/integrations/images/proxy.py`) | Browser / Client (`DeckifyImage`) | Steam CEF CSP forbids external/file URLs; backend caches under `IMAGE_CACHE_DIR` (2 MB cap) and serves data URIs. |
| Local audio playback subprocess (`mpv`/`ffplay`/etc.) & PipeWire routing | API / Backend (`py_modules/domains/playback/local_player.py`) | OS Audio (PipeWire / PulseAudio) | Requires UID 1000 subprocess spawn with `LD_LIBRARY_PATH` stripped and `steamwebhelper`-safe sink-input routing. |
| Playback source arbitration & mutual auto-pause | API / Backend (`PlaybackStateMachine`, `controls.py`) | Browser / Client (`usePlaybackStatus`) | Single source of truth prevents Spotify and local audio from playing simultaneously or showing stale state. |
| Multi-account registry, `tokens.json` migration, `0o600` storage | API / Backend (`py_modules/core/profiles.py`, `config.py`) | Database / Storage (`StorageService` v3) | Secrets never leave backend; strict `0o600` atomic writes and `profile_id` SQLite namespacing enforce isolation. |
| OAuth `"Add Account"` atomic commit after `/me` | API / Backend (`py_modules/integrations/spotify/oauth_server.py`) | Browser / Client (`AccountsCard.tsx` QR modal) | Existing active session must stay untouched on cancel/error until `/me` confirms `user_id`. |
| `LocalMusicTab`, `AccountsCard`, QAM switcher, 9-locale i18n | Browser / Client (`src/features/`, `src/app/qam/`) | API / Backend (via `rpcClient.ts`) | Controller-navigable UI using `flow-children="horizontal"` and semantic CSS variables. |

## Standard Stack

### Core (Zero New External Dependencies)
| Library / Tool | Version | Purpose | Why Standard |
|----------------|---------|---------|--------------|
| Python stdlib (`struct`, `zlib`, `hashlib`, `os`, `pathlib`, `sqlite3`, `asyncio`, `subprocess`) | 3.11+ (`pyproject.toml:4`) | Binary MP3/FLAC parsing, SQLite WAL storage, Unix socket IPC, subprocess control | Hard platform invariant: pure-stdlib Python only, no PyPI packages `[VERIFIED: pyproject.toml:4]`. |
| Existing `py_modules/core/atomic_io.py` | in-repo | `atomic_write_bytes` / `atomic_write_json(..., mode=0o600)` | Crash-safe atomic `0o600` writes with `fsync` `[VERIFIED: py_modules/core/atomic_io.py:10-61]`. |
| Existing `py_modules/integrations/images/proxy.py` | in-repo | `IMAGE_CACHE_DIR` LRU cache + `StorageService.evict_cache` | Reuses 50 MB LRU disk cache and `touch_cache_entry` `[VERIFIED: py_modules/integrations/images/proxy.py:15-124]`. |
| Existing `valibot` + `scripts/codegen.py` | `^1.5.0` `[VERIFIED: package.json:64]` | Contract SSOT (`RPC_SPECS` → JSON Schema, TS, Valibot) | Keeps Python/TS contracts locked in CI `[VERIFIED: scripts/codegen.py:1-409]`. |
| Existing `@decky/ui` + `@decky/api` + `react-icons` | `^4.11.1` / `^1.1.3` / `^5.5.0` `[VERIFIED: package.json:37,59,62]` | GamepadUI navigation (`Focusable`), RPC bridge, icons | Standard Decky plugin UI stack. |

### External Runtime Binaries (Optional, Auto-Detected on SteamOS)
| Binary | Priority | Role | Notes |
|--------|----------|------|-------|
| `mpv` | 1 (preferred) | Full playback + pause + seek + position via `--input-ipc-server` JSON IPC | Supports MP3 & FLAC, accurate seeking, runtime property queries `[ASSUMED]` (verify availability on live Steam Machine during execution). |
| `ffplay` | 2 | Playback via `-nodisp -autoexit -loglevel quiet` | No runtime IPC seek/pause; pause via `SIGSTOP`/`SIGCONT` or kill+restart at tracked offset `[ASSUMED]`. |
| `gst-launch-1.0` | 3 | Playback via `playbin uri=file://...` | Supports MP3/FLAC if GStreamer plugins installed; read-only progress bar `[ASSUMED]`. |
| `pw-play` / `paplay` | 4 (fallback) | Playback of FLAC (and MP3 only if PipeWire/libsndfile supports it) | Read-only progress bar; warn clearly if format unsupported `[ASSUMED]`. |

**Installation:** None — zero new npm or PyPI packages are added in Phase 40.

## Architecture Patterns

### System Architecture Diagram

```text
[Local Files: ~/Music, Steam Music, Extra Dirs]
        │  (symlink-safe os.walk, mtime/size check)
        ▼
[Pure-Stdlib Scanner & Parser] ──(embedded <=2MB or folder.jpg/cover.jpg/png)──► [IMAGE_CACHE_DIR (LRU)]
        │                                                                                │
        ▼                                                                                ▼
[StorageService SQLite v3: local_tracks]                                      [get_image / Base64 Proxy]
        │                                                                                │
        ▼                                                                                ▼
[LocalPlayerManager (mpv/ffplay/gst/pw-play)] ◄──(mutual auto-pause)──► [Spotify Controls / librespot]
   │ LD_LIBRARY_PATH stripped                                                     │
   │ media.name/node = deckify_local_player                                       ▼
   ├──► [PipeWire EQ / Game Ducking / Sleep Timer] (steamwebhelper excluded) [PlaybackStateMachine]
   │                                                                              │
   └──► [Suspend Bookmark & Unload Save]                                          ▼
                                                                      [NowPlaying / QAM / Overlay / MPRIS]

[Legacy tokens.json] ──(auto-migrate, 0o600 + .migrated.bak)──► [ProfileManager: profiles.json]
                                                                      │ (max 5 unique user_id)
                                                                      ├── profiles/<id>/tokens.json (0o600)
                                                                      ├── per-profile in-memory caches
                                                                      └── SQLite v3 profile_id namespace
                                                                          (outbox, stats, offsets, bookmarks)
```

### Recommended Project Structure

```text
py_modules/
├── core/
│   ├── profiles.py              # ProfileManager, migration, max-5 dedup, 0o600 atomic I/O
│   ├── config.py                # Shared + per-profile token helpers, local_music_dirs setting
│   ├── storage.py               # Schema v3: local_tracks + profile_id namespacing
│   └── privacy.py               # Inventory, Factory Reset wipes profiles/, diagnostics redaction
├── features/
│   └── local_music/
│       ├── __init__.py
│       ├── metadata.py          # Pure-stdlib MP3 (ID3v2.2/2.3/2.4, ID3v1, duration) & FLAC parser
│       └── scanner.py           # Multi-root symlink-safe scanner, mtime/size incremental SQLite sync
├── domains/
│   └── playback/
│       ├── local_player.py      # LocalPlayerManager (mpv JSON IPC -> ffplay -> gst -> pw-play/paplay)
│       └── fsm.py               # Add "local_player" source priority
src/
├── features/
│   ├── local/
│   │   └── LocalMusicTab.tsx    # Dedicated "Local" sidebar tab (All/Albums/Artists/Folders, empty state)
│   └── settings/
│       ├── AccountsCard.tsx     # Full multi-account management card inside GeneralCategory
│       ├── GeneralCategory.tsx  # Mount AccountsCard + optional Local Music Folders card
│       └── StorageDashboardCard.tsx  # Optional per-profile breakdown when profiles.length >= 2
└── i18n/locales/*.ts            # All 9 locales (de, en, es, fr, ja, ko, nl, pt-BR, zh-CN)
scripts/
└── cdp-tests/
    └── 20-phase40-local-multi.mjs
```

---

### Technical Area 1: Pure-Stdlib MP3 & FLAC Metadata Parsing + Security (`LOCAL-01`)

#### A. Symlink Escape Protection (Multi-Root)
Existing `resolve_safe_cache_path` (`py_modules/core/paths.py:7-33`) validates a single flat filename inside one cache dir. For multi-root recursive scanning (`~/Music`, `~/.local/share/Steam/steamapps/music/`, and user-configured extra folders like `/run/media/...`):
- Normalize each configured root with `root_resolved = Path(os.path.expanduser(root)).resolve(strict=True)` (skip non-existent roots).
- Walk with `os.walk(root_resolved, followlinks=False)`.
- For every directory and file: if `Path(entry).is_symlink()` check `resolved = Path(entry).resolve(strict=False)` and accept **only** if `resolved.is_relative_to(root_resolved)`. Better yet, ignore symlinks resolving outside any configured root (D-08).
- Enforce extension allowlist: `.mp3` and `.flac` (case-insensitive).
- Guard against oversized/corrupt reads: never read an entire audio file into memory; parse headers/metadata blocks bounded by `MAX_TAG_BYTES` (e.g., 8 MB total ID3/metadata scan cap) and `MAX_LOCAL_COVER_BYTES = 2 * 1024 * 1024` (D-13).

#### B. MP3 Parsing Edge Cases (ID3v2.2 / v2.3 / v2.4 + ID3v1 + Duration)
- **ID3v2 header (10 bytes):** starts with `b"ID3"`, followed by `major` (2, 3, or 4), `minor`, `flags`, and a 4-byte **synchsafe** size (`((b0 & 0x7F) << 21) | ((b1 & 0x7F) << 14) | ((b2 & 0x7F) << 7) | (b3 & 0x7F)`). If bit 7 is set in any size byte, treat header as corrupt.
- **Unsynchronisation (flag `0x80`):** Replace `b"\xFF\x00"` with `b"\xFF"` on the tag body (ID3v2.2/v2.3 global unsync) or per-frame (ID3v2.4 data length indicator / frame flag `0x0002`).
- **Extended header (flag `0x40`):**
  - ID3v2.3: 4-byte big-endian size (excludes the 4 size bytes).
  - ID3v2.4: 4-byte synchsafe size (includes the 4 size bytes).
- **Frame headers:**
  - **ID3v2.2:** 3-byte ID (`TT2`, `TP1`, `TAL`, `TRK`, `TYE`, `PIC`), 3-byte big-endian size.
  - **ID3v2.3:** 4-byte ID (`TIT2`, `TPE1`, `TALB`, `TRCK`, `TYER`/`TDRC`, `APIC`), 4-byte big-endian size, 2-byte flags.
  - **ID3v2.4:** Same 4-byte IDs, **4-byte synchsafe** size, 2-byte flags. (Note: some encoders write non-synchsafe sizes in v2.4; if a size has bit 7 set or exceeds tag bounds, fall back defensively to skipping or stopping cleanly.)
- **Text encoding byte:**
  - `0x00`: ISO-8859-1 (`latin-1`)
  - `0x01`: UTF-16 with BOM (`utf-16`)
  - `0x02`: UTF-16BE (`utf-16-be`, ID3v2.4)
  - `0x03`: UTF-8 (`utf-8`, ID3v2.4)
  - Strip trailing `\x00` and split multi-value UTF-8/latin-1 frames on `\x00` (take first non-empty for title/album/artist or join artists with `", "`).
- **Embedded cover art (`APIC` / `PIC`):**
  - `APIC`: 1-byte encoding, null-terminated MIME string (latin-1), 1-byte picture type (prefer `3` = Front Cover, else first valid image), null-terminated description (encoded per byte 0), then raw image bytes.
  - `PIC` (v2.2): 1-byte encoding, 3-byte format (`JPG` / `PNG`), 1-byte picture type, null-terminated description, raw bytes.
  - Enforce `len(image_bytes) <= 2 * 1024 * 1024` (D-13). If oversized, skip and fall back to folder image or placeholder.
  - Detect actual MIME from magic bytes (`\xff\xd8\xff` → `image/jpeg`, `\x89PNG\r\n\x1a\n` → `image/png`, `RIFF....WEBP` → `image/webp`) instead of trusting tag MIME blindly.
- **ID3v1 / ID3v1.1 fallback (last 128 bytes):**
  - Starts with `b"TAG"`: title `[3:33]`, artist `[33:63]`, album `[63:93]`, year `[93:97]`, track `data[126]` if `data[125] == 0`.
  - Decode as `latin-1` and strip `\x00` + whitespace.
- **Duration estimate (CBR & VBR):**
  - Start reading at `audio_offset` (after ID3v2 header + size). Scan up to 64 KB for the first valid MPEG frame sync (`0xFFE0` mask: `b0 == 0xFF and (b1 & 0xE0) == 0xE0`).
  - Parse MPEG version (`MPEG1`, `MPEG2`, `MPEG2.5`), layer (`Layer III`), bitrate index, sample rate index, channel mode.
  - Check Xing/Info header (inside first frame after side-info: 32/17 bytes for MPEG1 stereo/mono, 17/9 for MPEG2) or `VBRI` header (at offset +32). If frame count flag (`0x01`) is present: `duration_ms = int(frames * samples_per_frame / sample_rate * 1000)`.
  - Otherwise estimate CBR: `audio_bytes = max(0, file_size - audio_offset - (128 if has_id3v1 else 0))`; `duration_ms = int((audio_bytes * 8) / bitrate_bps * 1000)`.
  - Never raise on malformed frames — return `duration_ms = 0` and fall back to filename/parent folder name.

#### C. FLAC Parsing Edge Cases (`fLaC`, `STREAMINFO`, `VORBIS_COMMENT`, `PICTURE`)
- Starts with magic `b"fLaC"` (4 bytes).
- Loop metadata blocks until `is_last = (header[0] & 0x80) != 0`:
  - `block_type = header[0] & 0x7F`
  - `block_len = int.from_bytes(header[1:4], "big")`
  - Reject absurd block lengths (e.g., `block_len > 16 * 1024 * 1024` or past EOF) to prevent OOM on corrupt files.
- **Type `0` (`STREAMINFO`, 34 bytes):**
  - Bytes `10..17` (8 bytes, big-endian uint64):
    - `sample_rate = (val >> 44) & 0xFFFFF` (20 bits)
    - `channels = ((val >> 41) & 0x7) + 1` (3 bits)
    - `bits_per_sample = ((val >> 36) & 0x1F) + 1` (5 bits)
    - `total_samples = val & 0xFFFFFFFFF` (36 bits)
  - `duration_ms = int(total_samples * 1000 / sample_rate)` if `sample_rate > 0` else `0`.
- **Type `4` (`VORBIS_COMMENT`):**
  - Little-endian lengths (`<I`): vendor_len + vendor_str, then `comment_count`, then `comment_len` + UTF-8 `KEY=VALUE` strings.
  - Upper-case keys: `TITLE`, `ARTIST`, `ALBUMARTIST`, `ALBUM`, `TRACKNUMBER` (handle `"3/12"`), `DATE`/`YEAR`.
- **Type `6` (`PICTURE`):**
  - Big-endian uint32 fields (`>I`): `pic_type`, `mime_len`, `mime`, `desc_len`, `desc`, `width`, `height`, `depth`, `colors`, `data_len`, `data`.
  - Skip allocating `data` immediately if `data_len > 2 * 1024 * 1024` (D-13); seek past it instead!
  - Prefer `pic_type == 3` (Front Cover).

#### D. Cover Art Caching & Base64 Delivery
- Check embedded cover first (<= 2 MB); if none or oversized, check same directory in order: `folder.jpg`, `cover.jpg`, `cover.png` (case-insensitive check on directory listing, also <= 2 MB and not escaping configured root via symlink).
- Store extracted/copied bytes under `IMAGE_CACHE_DIR` (`py_modules/integrations/images/proxy.py:15`) keyed by a deterministic cache key such as `local:<sha256(abs_path:mtime:size)>` hashed to `<sha256>.bin` + `<sha256>.meta` and registered via `StorageService.touch_cache_entry(hash, "images", cache_path, len(body), ttl_seconds=DEFAULT_CACHE_TTL_SECONDS)` so the existing 50 MB LRU eviction covers local art automatically.
- **Important:** `get_image(url)` in `py_modules/integrations/images/proxy.py` currently rejects non-HTTPS URLs via `_validate_image_url` (`proxy.py:36-46`). Add an explicit local-cover branch (e.g., `local-cover://<sha256_hex>`) that validates strict 64-char hex hash via `resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{hash}.bin")` and returns `(content_type, body)` directly — never weakening HTTPS SSRF validation for remote URLs!

---

### Technical Area 2: Local PipeWire Subprocess Player & FSM Integration (`LOCAL-01`)

#### A. Player Binary Detection & IPC Strategy
Detect binaries once lazily via `shutil.which` in order (D-03):
1. **`mpv`** (best UX — full pause/resume/seek/position):
   - Launch: `mpv --no-video --no-terminal --audio-display=no --input-ipc-server=<runtime_dir>/local_mpv.sock --audio-client-name=deckify_local_player --volume=100 -- <file_path>`
   - Set `start_new_session=True`, strip `LD_LIBRARY_PATH`, run as UID 1000 via `_build_deck_command`.
   - JSON IPC over Unix socket:
     - Pause/resume: `{"command": ["set_property", "pause", true/false]}`
     - Seek: `{"command": ["seek", position_s, "absolute"]}`
     - Position/duration poll: `{"command": ["get_property", "time-pos"]}`, `{"command": ["get_property", "duration"]}`
     - End-of-file: listen for `{"event": "end-file", "reason": "eof"}` to trigger D-05 auto-advance.
   - Note: `mpv` supports setting `start=<sec>` at launch when resuming from suspend-bookmark.
2. **`ffplay`**:
   - Launch: `ffplay -nodisp -autoexit -loglevel quiet -ss <start_s> -- <file_path>`
   - No IPC seek/pause. Track elapsed position with `time.monotonic()`; pause via `os.kill(pid, signal.SIGSTOP)` / resume via `SIGCONT` (or kill and relaunch with `-ss` on seek — mark `can_seek=False` if pause-only is safer).
3. **`gst-launch-1.0`**:
   - Launch: `gst-launch-1.0 -q playbin uri=<file_uri>`
   - Read-only progress bar (`can_seek=False`).
4. **`pw-play` / `paplay`**:
   - Fallback primarily for FLAC/uncompressed; if `.mp3` fails (non-zero exit), emit clear toast error without crashing (D-03). Read-only progress bar (`can_seek=False`).

#### B. `steamwebhelper`-Safe PipeWire Sink-Input Isolation (D-06)
Verified in `py_modules/domains/audio/engine.py:75-83` and `engine.py:174`:
```python
_SPOTIFY_SINK_ALLOWLIST = ("librespot", "spotify", "com.spotify.client", "deckify_eq_out", "effect_output.deckify_eq")
```
To make Equalizer, game-ducking, and Sleep Timer fade-out apply automatically to local playback:
- Pass `--audio-client-name=deckify_local_player` (for `mpv`) and/or `PULSE_PROP=media.role=music application.name=deckify_local_player` in the subprocess env.
- Add `"deckify_local_player"` to `_SPOTIFY_SINK_ALLOWLIST` in `py_modules/domains/audio/engine.py:174` (and pass the local player's PID into `pids` when resolving active sink inputs in `volume.py`).
- Keep `_is_denied_ui_stream(low)` (`engine.py:75-83`) untouched so `steamwebhelper` / `Chromium` streams are always ignored.

#### C. `PlaybackStateMachine` & Mutual Auto-Pause (D-01, D-02, D-05, D-07)
In `py_modules/domains/playback/fsm.py:29-43`:
- Add `"local_player": 4` (highest priority when active local playback runs) or manage via a clean source check so Spotify `web_api` / `onevent` polls do not overwrite an active local track while local playback is running.
- Add an explicit `active_source: "spotify" | "local"` field on `LocalPlayerManager` (and expose `media_type: "local"` / `is_local: true` in `TrackMeta` — already passthrough in `py_modules/contracts/playback.py:24-42`!).
- **Mutual auto-pause:**
  - When `local_player.play_track(...)` starts: if Spotify is playing (`plugin._poll_play_state == "playing"`), call `control_playback(plugin, "pause")` best-effort before spawning the local subprocess.
  - When Spotify `control_playback(plugin, "play")` (or `play_tracks` / `quick_play_pinned`) runs: if `local_player.is_playing` (or paused/loaded), pause `local_player` first.
- **Polling guard (`py_modules/domains/playback/polling.py`):** When `local_player.is_active` and `local_player.is_playing`, skip overwriting `_poll_play_state`, `_poll_track_id`, `_track_meta`, and `PlaybackStateMachine` with Spotify `web_api` idle/paused snapshots.
- **Auto-advance (D-05):** On `eof`, advance index in the active local queue respecting `plugin._shuffle_state` and `plugin._repeat_state` (`"off"` / `"context"` / `"track"`). At the end of the list with `repeat == "off"`, transition FSM to `"paused"`/`"idle"` without resuming Spotify.
- **Suspend / wake & unload (D-07):** Save `{ "source": "local", "path": ..., "position_ms": ..., "timestamp": ... }` into `StorageService.save_session_bookmark(...)` / `SESSION_BOOKMARK_FILE` and pause/terminate the subprocess cleanly. Do NOT auto-resume local playback on wake.
- **Like & Options (D-14):** In `control_playback` / `toggle_like_track`, if active track is local, return `{"ok": False, "error": "Not available for local files", "local": True}` so frontend shows the toast gracefully.
- **MPRIS:** Because `MprisBridge.sync_from_plugin()` reads plugin state (`_track_meta`, `_poll_play_state`, `_poll_progress_ms`, `_poll_duration_ms`), updating those fields from `LocalPlayerManager` keeps MPRIS, `NowPlayingTab`, `QuickAccessMenu`, and `DeckifyOverlay` synchronized automatically.

---

### Technical Area 3: Multi-Account Profile Storage, Migration & Lifecycle (`MULTI-01`)

#### A. On-Disk Layout (`0o600` Permissions)
Current layout (`py_modules/core/config.py:64-66`):
- `settings.json` (shared device settings, `SettingsV2`)
- `tokens.json` (single-account OAuth tokens)
- `deckify.db` (SQLite WAL)

Proposed Phase 40 layout (inside `decky.DECKY_PLUGIN_SETTINGS_DIR`):
- `settings.json` — **Shared (device-level):** audio/EQ, game soundtracks, local music folders, chords, language/theme (D-15).
- `profiles.json` (`0o600` atomic write) — Profile registry:
  ```json
  {
    "schema_version": 1,
    "active_profile_id": "<user_id_or_legacy_default>",
    "profiles": [
      {
        "profile_id": "<sanitized_id>",
        "spotify_user_id": "<spotify_me_id>",
        "display_name": "Alice",
        "nickname": "",
        "avatar_url": "https://i.scdn.co/...",
        "spotify_client_id": "<client_id>",
        "scopes_version": 8,
        "added_at": 1734110000.0,
        "last_used_at": 1734110000.0,
        "linked_steam_id64": "76561198000000000",
        "linked_steam_name": "AliceSteam",
        "liked_cache": {},
        "recently_played": [],
        "pinned_playlists": [],
        "search_history": [],
        "playlist_folders": []
      }
    ]
  }
  ```
- `profiles/<profile_id>/tokens.json` (`0o600` atomic write) — Strictly `{access_token, refresh_token, token_expires_at}`.
- `profile_id` sanitization: strict allowlist `^[A-Za-z0-9_-]{1,64}$` so it can never traverse outside `profiles/`.

#### B. Seamless Automatic Migration (D-16)
On startup, before loading active tokens:
1. If `profiles.json` already exists, load it and validate active profile.
2. If `profiles.json` does **not** exist and legacy `tokens.json` exists with non-empty `access_token` or `refresh_token`:
   - Backup legacy `tokens.json` → `tokens.json.migrated.bak` (`0o600`).
   - Create initial profile entry (`profile_id = "default"`, `spotify_user_id = ""`, `display_name = "Primary Account"`, copying `spotify_client_id`, `scopes_version`, `pinned_playlists`, `search_history`, `playlist_folders` from shared settings if present).
   - Write `profiles/default/tokens.json` (`0o600`) and `profiles.json` (`0o600`).
   - Keep `tokens.json` fallback read only if `profiles.json` is absent. Once `/me` succeeds later during normal operation, backfill `spotify_user_id`, `display_name`, and `avatar_url` on the `"default"` profile (keeping its `profile_id` stable or remapping its SQLite rows cleanly inside one transaction).
3. **Deduplication & Cap (D-17):** Cap at `MAX_PROFILES = 5`. When adding an account whose `/me` returns an existing `spotify_user_id`, update that profile's tokens/metadata **in place** instead of creating a duplicate or failing the 5-profile cap.

#### C. SQLite Schema v3 Namespacing (`py_modules/core/storage.py`)
Current `SCHEMA_VERSION = 2` (`py_modules/core/storage.py:20`). Bump to `SCHEMA_VERSION = 3`:
- Add `local_tracks` table (shared, device-level):
  ```sql
  CREATE TABLE IF NOT EXISTS local_tracks (
      path TEXT PRIMARY KEY,
      root_dir TEXT NOT NULL,
      title TEXT NOT NULL,
      artist TEXT NOT NULL,
      album TEXT NOT NULL,
      album_artist TEXT NOT NULL DEFAULT '',
      track_number INTEGER NOT NULL DEFAULT 0,
      year TEXT NOT NULL DEFAULT '',
      duration_ms INTEGER NOT NULL DEFAULT 0,
      format TEXT NOT NULL,
      size_bytes INTEGER NOT NULL,
      mtime REAL NOT NULL,
      cover_key TEXT,
      updated_at REAL NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_local_tracks_album ON local_tracks (album, artist);
  CREATE INDEX IF NOT EXISTS idx_local_tracks_artist ON local_tracks (artist);
  CREATE INDEX IF NOT EXISTS idx_local_tracks_root ON local_tracks (root_dir);
  ```
- Namespace per-profile tables by adding `profile_id TEXT NOT NULL DEFAULT 'default'` (with SQLite `ALTER TABLE` for `offline_mutation_outbox`, or table-rebuild for tables whose PRIMARY KEY changes):
  - `offline_mutation_outbox`: `ALTER TABLE offline_mutation_outbox ADD COLUMN profile_id TEXT NOT NULL DEFAULT 'default'` + index `idx_outbox_profile_status (profile_id, status, created_at)`. All existing `enqueue_outbox_mutation`, `list_outbox_mutations`, `compact_outbox_mutations`, `clear_outbox_mutations`, `get_outbox_summary` accept optional `profile_id: str = "default"` (defaulting to `"default"` preserves 100% backward compatibility with existing unit tests!).
  - `listening_stats_daily`: rebuild with `PRIMARY KEY (profile_id, date_key)` preserving existing rows under `'default'`.
  - `lyrics_offsets`: rebuild with `PRIMARY KEY (profile_id, track_id)` preserving existing rows under `'default'`.
  - `session_bookmarks`: rebuild with `PRIMARY KEY (profile_id)` (removing `CHECK (id = 1)`) preserving existing row under `'default'`.
  - Note on `storage.py`: keep all existing method signatures backward-compatible by adding keyword-optional `profile_id: str = "default"`.

#### D. `backup.py`, `privacy.py` & Factory Reset (D-19)
- **`py_modules/features/backup.py:36-43`:** Add `"profiles"`, `"active_profile_id"` to `REDACTED_SETTING_KEYS`. Exports shared settings only; never includes `profiles.json` or `profiles/*/tokens.json`.
- **`py_modules/core/privacy.py`:**
  - `get_local_data_inventory()` (`privacy.py:69-132`): include `profiles/` directory & `profiles.json` byte size inside the `tokens` entry (or an explicit `profiles` breakdown).
  - `factory_reset()` (`privacy.py:157-259`): unlink `profiles.json` and `tokens.json.migrated.bak`, and `shutil.rmtree(profiles_dir)` safely. Reset `plugin._profiles_manager` in-memory state.
  - `export_diagnostics_zip()` (`privacy.py:351`): redact any `profile_id`/token fields (already scrubbed by `redact_text` in `py_modules/core/logging.py:49-56`, and never include `profiles.json` or `tokens.json` in the zip).
- **`StorageDashboardCard` (D-21):** Extend `get_storage_usage` (`py_modules/core/settings_rpc.py:360`) response with optional `profiles_breakdown?: Array<{ profile_id: string; label: string; bytes: number }>`. Render the subtle per-profile breakdown in `StorageDashboardCard.tsx` **only** when `profiles_breakdown.length >= 2`.

#### E. OAuth `"Add Account"` Flow & Profile Switch Lifecycle (D-23, D-24, D-25)
- **`py_modules/integrations/spotify/oauth_server.py:36-182`:**
  - Add optional `purpose: str = "login"` (`"login"` | `"add_account"`) to `start_oauth(self, mode="local", purpose="login")` — or a dedicated flag `self._oauth_add_account = (purpose == "add_account")`.
  - In `_handle_oauth_callback` (`oauth_server.py:131-182`): when `add_account` is True, **do NOT overwrite** `self._access_token` / `self._refresh_token` / active `tokens.json` yet! First call `GET /v1/me` with the new `access_token`. Only after `/me` succeeds with a valid `id`, atomically create or update the profile entry in `ProfileManager` (respecting `MAX_PROFILES = 5` and deduplicating by `spotify_user_id`), emit `decky.emit("profiles_changed", ...)`, and keep the existing active session untouched on cancel/error/limit-exceeded.
- **Profile switch (`switch_profile(profile_id)`):**
  1. Pause active Spotify playback if playing (best-effort `control_playback("pause")`).
  2. Flush coalesced SQLite writes & stats for the outgoing profile.
  3. Clear in-memory caches (`_liked_cache.clear()`, `_poll_play_state`, `_poll_track_id`, `_track_meta`, `_context_uri`, `_active_device`, `_poll_volume`).
  4. Swap `plugin._access_token`, `plugin._refresh_token`, `plugin._token_expires_at`, `plugin._settings["spotify_client_id"]`, and `StorageService` active `profile_id` namespace.
  5. Reset `PlaybackStateMachine` to `"idle"` with incremented `seq`.
  6. **Do NOT hard-kill `librespot` / `spotify_client`** unless required for auth (D-23).
  7. Emit `profiles_changed` and return `{"ok": True, "profile": ...}`.
  8. Note: Guard `switch_profile` with a boolean/asyncio lock so concurrent taps cannot interleave token swaps (D-25 disabled state in UI).

#### F. Steam User Account Linking (`MULTI-01`)
Deckify already ships a pure-stdlib text KeyValues parser `parse_text_vdf(content)` in `py_modules/integrations/steam/vdf_parser.py:148-160` (bounded by `_MAX_DEPTH = 32` and `_MAX_VDF_BYTES = 8 * 1024 * 1024`). Reuse it to read SteamOS accounts from `~/.local/share/Steam/config/loginusers.vdf` (read-only, never blocking or modifying Steam files).

- **Local Steam account schema (`loginusers.vdf`):**
  ```text
  "users"
  {
      "76561198000000000"
      {
          "AccountName"   "alice_steam"
          "PersonaName"   "Alice"
          "MostRecent"    "1"
          "Timestamp"     "1734110000"
      }
  }
  ```
  - Parse defensively: check file size `<= _MAX_VDF_BYTES`, open read-only with `encoding="utf-8", errors="replace"`, validate `steam_id64` matches `^\d{17}$`.
  - Use `PersonaName` as display label (falling back to `AccountName`, then `steam_id64`).
  - Sort users with `MostRecent == "1"` first, then descending `Timestamp`.
- **Active Steam user detection:**
  1. **Primary (frontend CEF, when available):** Check `window.SteamClient?.User?.CurrentUser` or `window.App?.GetCurrentUser()` defensively (optional chaining inside `try/catch`; never rely on undocumented internals) and pass `active_steam_id64` to backend on mount / user switch `[ASSUMED]`.
  2. **Fallback (pure Python, read-only):** Read `loginusers.vdf` and pick the entry with `MostRecent == "1"` (or highest `Timestamp` if none has `MostRecent == "1"`).
- **Linking model & edge cases:**
  - Linking is **optional** (`linked_steam_id64: str | None = None`, `linked_steam_name: str | None = None` in `profiles.json`).
  - **1:1 uniqueness:** One Steam account links to at most one Spotify profile. Linking a `steam_id64` that is already linked to profile A onto profile B automatically unlinks it from profile A (atomic update inside `ProfileManager`).
  - **On startup / Steam user change:** If the detected active `steam_id64` matches a profile that is not currently active, automatically call `switch_profile(target_id)` and show toast `"Switched to {name}"` (respecting the switch lock so concurrent triggers coalesce). If no profile is linked to that Steam user, do a **graceful no-op** (stay on the current profile).
  - **Privacy, Backup & Removal:** `linked_steam_id64` / `linked_steam_name` live strictly in `profiles.json` (never in shared `settings.json` backups or Diagnostics Zip exports), are never logged with tokens, and are wiped automatically on profile removal or Factory Reset.

---

### Technical Area 4: RPC Contract Codegen Pipeline

Verified in `scripts/codegen.py:18-409` and `tests/contract/test_plugin_api.py:668-735`:
1. `CONTRACT_MODULES = ("common", "features", "playback", "library", "settings", "rpc")` (`scripts/codegen.py:18`).
2. Add new result dataclasses in `py_modules/contracts/rpc.py` decorated with `@contract(passthrough=True)` (or `False` for strict schemas) and add entries to `RPC_SPECS` (`py_modules/contracts/rpc.py:253`).
3. Expose matching `async def <name>(self, ...)` methods decorated with `@rpc_safe` directly on `main.Plugin`.
4. Run `pnpm run codegen` to regenerate:
   - `contracts/*.schema.json`
   - `src/contracts/rpc.ts`
   - `src/contracts/validators.ts`
   - `src/contracts/settingsMeta.ts`
5. Add matching typed wrapper methods in `src/core/rpcClient.ts` using the exact wire names from `RPC_SPECS`.
6. Contract test `tests/contract/test_plugin_api.py:668-735` enforces **1:1 alignment**: every `RPC_SPECS` key MUST exist as a callable on `main.Plugin`, and every `rpcClient.ts` wire name MUST exist in `RPC_SPECS` and on `main.Plugin`.

**Suggested Phase 40 RPCs:**
- Local Music (`LOCAL-01`): `scan_local_music(force: bool)`, `get_local_library(group_by: str, query: str)`, `play_local_track(path: str, queue_paths: list[str] | None)`, `control_local_playback(action: str, position_ms: int | None)`, `refresh_local_track_metadata(path: str)`, `add_local_music_folder(path: str)`, `remove_local_music_folder(path: str)`.
- Multi-Account (`MULTI-01`): `get_profiles()`, `switch_profile(profile_id: str)`, `remove_profile(profile_id: str)`, `rename_profile(profile_id: str, nickname: str)`, `get_steam_users()`, `link_profile_to_steam_user(profile_id: str, steam_id64: str | None)`, `notify_active_steam_user(steam_id64: str)` (and extend `start_oauth(mode: str, purpose: str)` with default `"login"` so existing callers stay compatible).

**SettingsV2 registration:** Add `local_music_dirs: list[str]` to `FeaturesSettings` (or `LibrarySettings`) in `py_modules/contracts/settings.py` + `DEFAULT_SETTINGS` in `py_modules/core/config.py` + `public_keys` in `py_modules/core/settings_rpc.py:86-168`.

---

## Don't Hand-Roll

| Problem | Don't Build | Use Instead | Why |
|---------|-------------|-------------|-----|
| Atomic `0o600` JSON writes | Custom `open()` + `os.replace` | `atomic_write_json(..., mode=0o600)` (`py_modules/core/atomic_io.py:52`) | Handles `NamedTemporaryFile`, `fsync`, `chmod`, directory `fsync`, and cleanup. |
| Disk image cache & LRU eviction | Separate local cover cache folder | `IMAGE_CACHE_DIR` + `StorageService.touch_cache_entry` (`py_modules/integrations/images/proxy.py:15,115`) | Enforces 50 MB quota and integrates with `StorageDashboardCard`. |
| Single-file path traversal check | Manual `startswith` string checks | `Path.resolve().is_relative_to(root_resolved)` (pattern from `py_modules/core/paths.py:30`) | Prevents symlink escapes and prefix bypasses (`/tmp/music2` vs `/tmp/music`). |
| Secret redaction in logs | Ad-hoc regexes | `redact_text` / `RedactingFilter` (`py_modules/core/logging.py:49,67`) | Already scrubs `access_token`, `refresh_token`, `Bearer`, `spotify_client_id`. |
| Contract validation | Manual TS interfaces | `RPC_SPECS` + `pnpm run codegen` (`scripts/codegen.py`) | Guaranteed Python/TS/Valibot parity checked in CI. |
| Controller focus & pill bars | `flow-children="row"` | `flow-children="horizontal"` + `DeckifyPillButton` | SteamOS spatial navigation jumps vertically on `"row"`. |

## Common Pitfalls

### Pitfall 1: ID3v2.4 Non-Synchsafe Frame Sizes & Unsynchronisation
**What goes wrong:** Parser crashes or skips valid frames on ID3v2.4 files written by older tools (e.g., iTunes/Windows Media Player) that encode frame sizes as raw big-endian ints instead of synchsafe ints, or uses `0xFF 0x00` unsync bytes inside `APIC` JPEGs.
**How to avoid:** Always validate frame size against remaining tag bounds before slicing; support both synchsafe decoding and defensive fallback if bit 7 is set. Always decode unsynchronisation on `APIC` payloads when flag `0x80` (tag) or `0x02` (frame) is set.
**Warning signs:** Missing titles/covers on a subset of real-world MP3s while synthetic test files pass.

### Pitfall 2: Oversized Embedded Cover Art Causing Memory Spikes
**What goes wrong:** A single high-res FLAC `PICTURE` block (10–25 MB PNG) stalls the Decky Python event loop or bloats `IMAGE_CACHE_DIR`.
**How to avoid:** Check `data_len > 2 * 1024 * 1024` (D-13) **before** calling `f.read(data_len)`. Skip oversized blocks and fall back to `folder.jpg`/`cover.jpg`/`cover.png` or the UI placeholder.

### Pitfall 3: `get_image()` Rejecting Local Covers or Weakening SSRF Guards
**What goes wrong:** Passing a raw filesystem path (`/home/deck/Music/...`) into `get_image()` either fails `_validate_image_url` (`proxy.py:36`) or opens an arbitrary file-read vulnerability if unchecked.
**How to avoid:** Use an opaque scheme `local-cover://<64-char-sha256>` that resolves exclusively inside `IMAGE_CACHE_DIR` via `resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{h}.bin")`.

### Pitfall 4: Spotify Poll Loop Overwriting Local Playback State
**What goes wrong:** While a local MP3/FLAC plays, the background `polling.py` loop polls `GET /me/player`, receives `204 No Content` or `paused`, and resets `PlaybackStateMachine` to `idle`, stopping `NowPlayingTab` and MPRIS.
**How to avoid:** Guard `_poll_playback` (`py_modules/domains/playback/polling.py:50`) when `local_player.is_active` and `is_playing` (or pause-focused local session) so Spotify idle polls never clobber local FSM state.

### Pitfall 5: `steamwebhelper` Audio Muting
**What goes wrong:** Adjusting local player sink-input volume by matching `"chromium"` or broad regexes accidentally mutes Steam UI click sounds.
**How to avoid:** Tag the local player stream as `deckify_local_player`, add `"deckify_local_player"` to `_SPOTIFY_SINK_ALLOWLIST` (`engine.py:174`), and keep `_is_denied_ui_stream()` (`engine.py:75-83`) as the first filter.

### Pitfall 6: `add_account` OAuth Clobbering Active Session on Cancel/Failure
**What goes wrong:** Reusing `_handle_oauth_callback` verbatim immediately overwrites `self._access_token` and `tokens.json`, logging the user out of their current account if `/me` fails or the 5-profile cap is hit.
**How to avoid:** When `add_account=True`, hold the exchanged token in a local variable, call `/v1/me` first, check deduplication/cap, and commit to `profiles.json` + `profiles/<id>/tokens.json` only after `/me` succeeds.

### Pitfall 7: Forgetting `src/contracts/types.ts` `ViewMode` or All 9 Locales
**What goes wrong:** Adding `"local"` to `Sidebar.tsx` without adding it to `ViewMode` / `ALL_MODES` (`src/contracts/types.ts:26-59`) breaks TS compilation and tab cycling; missing keys in any of the 9 locale files fails `TranslationDictionary` typecheck (`de`, `en`, `es`, `fr`, `ja`, `ko`, `nl`, `pt-BR`, `zh-CN`).
**How to avoid:** Update `ViewMode`, `ALL_MODES`, and all 9 files in `src/i18n/locales/` in lockstep with `en.ts`.

### Pitfall 8: Existing `RPC_SPECS` Contract Test Failure
**What goes wrong:** Adding a new method in `rpcClient.ts` without registering it in `RPC_SPECS` and `main.Plugin` fails `tests/contract/test_plugin_api.py:668-735`.
**How to avoid:** Always update `py_modules/contracts/rpc.py`, `main.py`, `src/core/rpcClient.ts`, and run `pnpm run codegen` + `pytest tests/contract/test_plugin_api.py`.

## Code Examples

### 1. Symlink-Safe Multi-Root Check (Pure Stdlib)
```python
from pathlib import Path

def is_path_within_roots(candidate: Path, resolved_roots: list[Path]) -> Path | None:
    """Return the owning resolved root if candidate resolves inside one, else None."""
    try:
        resolved = candidate.resolve(strict=False)
    except OSError:
        return None
    for root in resolved_roots:
        if resolved.is_relative_to(root):
            return root
    return None
```

### 2. Synchsafe Integer Decode & FLAC STREAMINFO Bitfields
```python
def decode_synchsafe(raw: bytes) -> int | None:
    """Decode a 4-byte ID3v2 synchsafe integer, returning None if invalid."""
    if len(raw) != 4 or any(b & 0x80 for b in raw):
        return None
    return ((raw[0] & 0x7F) << 21) | ((raw[1] & 0x7F) << 14) | ((raw[2] & 0x7F) << 7) | (raw[3] & 0x7F)

def parse_flac_streaminfo(block: bytes) -> dict[str, int]:
    """Parse FLAC STREAMINFO (34 bytes) duration and sample format."""
    if len(block) < 34:
        return {"sample_rate": 0, "channels": 0, "bits_per_sample": 0, "duration_ms": 0}
    packed = int.from_bytes(block[10:18], "big")
    sample_rate = (packed >> 44) & 0xFFFFF
    channels = ((packed >> 41) & 0x7) + 1
    bits_per_sample = ((packed >> 36) & 0x1F) + 1
    total_samples = packed & 0xFFFFFFFFF
    duration_ms = int(total_samples * 1000 / sample_rate) if sample_rate > 0 else 0
    return {
        "sample_rate": sample_rate,
        "channels": channels,
        "bits_per_sample": bits_per_sample,
        "duration_ms": duration_ms,
    }
```

### 3. `mpv` JSON IPC Launch (with `LD_LIBRARY_PATH` Stripping & Sink Isolation)
```python
# Source: Deckify process isolation pattern (py_modules/core/process.py + engine.py)
cmd, env = _build_deck_command([
    mpv_bin,
    "--no-video",
    "--no-terminal",
    "--audio-display=no",
    f"--input-ipc-server={sock_path}",
    "--audio-client-name=deckify_local_player",
    "--volume=100",
    f"--start={max(0.0, start_ms / 1000.0):.3f}",
    "--",
    file_path,
])
env.pop("LD_LIBRARY_PATH", None)
env["PULSE_PROP"] = "media.role=music application.name=deckify_local_player"
```

### 4. Horizontal Filter Pills in `LocalMusicTab.tsx`
```tsx
// Source: Deckify spatial nav convention (GEMINI.md + D-11)
<Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
  {GROUP_MODES.map((m) => (
    <DeckifyPillButton
      key={m}
      data-testid={`local-filter-${m}`}
      onClick={() => setGroupMode(m)}
    >
      {t(`localMusic.filter.${m}`)}
    </DeckifyPillButton>
  ))}
</Focusable>
```

## Validation Architecture

### Test Framework
| Property | Value |
|----------|-------|
| Python Framework | `pytest` (with `pytest-asyncio`, `asyncio_mode = "auto"`) + `coverage` (`fail_under = 95`) `[VERIFIED: pyproject.toml:6-25]` |
| TS Framework | `vitest 5.1.0` + `@vitest/coverage-v8` (`lines/functions/statements: 95` on `src/core/**`, `src/contracts/**`) `[VERIFIED: vitest.config.ts:1-16]` |
| Linting / Typing | `ruff` (E, F, I, UP, B, SIM), `mypy` strict on `py_modules.contracts.*` & `py_modules.core.*`, `eslint src/`, `tsc --noEmit` `[VERIFIED: pyproject.toml:34-65, package.json:9-11]` |
| Contract Codegen | `pnpm run codegen:check` `[VERIFIED: package.json:13]` |
| Build & Bundle | `pnpm run build && pnpm run check:bundle` `[VERIFIED: package.json:7,15]` |
| Live CDP Suite | `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` (`scripts/cdp-tests/20-phase40-local-multi.mjs`) `[VERIFIED: package.json:14]` |

### Phase Requirements → Test Map
| Req ID | Behavior | Test Type | Automated Command | File Exists? |
|--------|----------|-----------|-------------------|-------------|
| LOCAL-01 | ID3v2.2/2.3/2.4, ID3v1, Xing/VBR/CBR duration, FLAC STREAMINFO/VORBIS/PICTURE parsing, 2 MB cover cap, corrupt-file resilience | unit | `python -m pytest tests/unit/test_local_metadata.py -x` | ❌ Wave 0 |
| LOCAL-01 | Multi-root symlink escape rejection, incremental `mtime`/size SQLite cache, folder fallback covers | unit | `python -m pytest tests/unit/test_local_scanner.py -x` | ❌ Wave 0 |
| LOCAL-01 | `LocalPlayerManager` binary fallback (`mpv`→`ffplay`→`gst-launch-1.0`→`pw-play`), `LD_LIBRARY_PATH` stripped, `steamwebhelper`-safe allowlist, mutual auto-pause, suspend bookmark, shuffle/repeat auto-advance | unit | `python -m pytest tests/unit/test_local_player.py -x` | ❌ Wave 0 |
| LOCAL-01 | `LocalMusicTab` empty state, filter pills (`flow-children="horizontal"`), no-autofocus search, Like disabled toast | unit | `pnpm exec vitest run src/features/local/LocalMusicTab.test.tsx` | ❌ Wave 0 |
| MULTI-01 | `ProfileManager` `0o600` atomic writes, `tokens.json` auto-migration + `.migrated.bak`, `user_id` dedup, max-5 cap, removal fallback | unit | `python -m pytest tests/unit/test_profiles.py -x` | ❌ Wave 0 |
| MULTI-01 | SQLite schema v3 `profile_id` namespacing (outbox, stats, offsets, bookmarks), migration from v2, `privacy.py` Factory Reset & `backup.py` redaction | unit | `python -m pytest tests/unit/test_storage_v3_profiles.py -x` | ❌ Wave 0 |
| MULTI-01 | `oauth_server` `"add_account"` commits only after `/me` succeeds; `switch_profile` pauses playback & clears caches without killing `librespot`; `loginusers.vdf` parsing, 1:1 SteamID64 linking & auto-switch | unit | `python -m pytest tests/unit/test_multi_account_oauth.py -x` | ❌ Wave 0 |
| MULTI-01 | `AccountsCard`, QAM dropdown, `StorageDashboardCard` conditional breakdown (2+ profiles only) | unit | `pnpm exec vitest run src/features/settings/AccountsCard.test.tsx` | ❌ Wave 0 |
| LOCAL-01 / MULTI-01 | 1:1 `RPC_SPECS` ↔ `rpcClient.ts` ↔ `main.Plugin` contract alignment & codegen drift check | contract | `pnpm run codegen:check; python -m pytest tests/contract/test_plugin_api.py -x` | ✅ (extend) |
| LOCAL-01 / MULTI-01 | Live Steam Machine UI verification (temp MP3/FLAC in `/tmp` cleaned up + read-only multi-account check) | cdp | `node scripts/build-cdp-bundle.mjs` + `scripts/steam-cdp-verify.mjs` | ❌ Wave 0 (`20-phase40-local-multi.mjs`) |

### Sampling Rate
- **Per task commit:** `python -m pytest <target_test> -x` and/or `pnpm exec vitest run <target_test>`
- **Per wave merge:** `pnpm run typecheck && pnpm run lint && pnpm run codegen:check && python -m ruff check py_modules main.py && python -m mypy py_modules/core py_modules/contracts`
- **Phase gate:** `pnpm run test:coverage && pnpm run build && pnpm run check:bundle` + live Steam Machine verification (`20-phase40-local-multi.mjs`) green before `/gsd-verify-work`

### Wave 0 Gaps
- [ ] `tests/unit/test_local_metadata.py` — pure-stdlib MP3/FLAC fixture builder & edge-case tests
- [ ] `tests/unit/test_local_scanner.py` — symlink escape & SQLite incremental scan tests
- [ ] `tests/unit/test_local_player.py` — subprocess fallback, IPC, mutual auto-pause & bookmark tests
- [ ] `tests/unit/test_profiles.py` — `ProfileManager` migration, dedup, cap & removal tests
- [ ] `tests/unit/test_storage_v3_profiles.py` — schema v3 migration, outbox isolation & Factory Reset tests
- [ ] `tests/unit/test_multi_account_oauth.py` — `add_account` atomic `/me` commit & `switch_profile` tests
- [ ] `src/features/local/LocalMusicTab.test.tsx` & `src/features/settings/AccountsCard.test.tsx`
- [ ] `scripts/cdp-tests/20-phase40-local-multi.mjs`

## Security Domain

### Applicable ASVS Categories
| ASVS Category | Applies | Standard Control |
|---------------|---------|-----------------|
| V2 Authentication | yes | Reuse existing PKCE S256 + `secrets.compare_digest` OAuth state check (`oauth_server.py:140`); commit `add_account` only after `/v1/me` succeeds. |
| V3 Session Management | yes | Per-profile `profiles/<id>/tokens.json` with `0o600` atomic writes; active token swapped under lock; Factory Reset removes all profiles. |
| V4 Access Control | yes | Strict `profile_id` allowlist regex (`^[A-Za-z0-9_-]{1,64}$`); SQLite `profile_id` filter on every per-profile query and outbox replay. |
| V5 Input Validation | yes | Multi-root `Path.resolve().is_relative_to(root_resolved)` symlink guard; `.mp3`/`.flac` allowlist; bounded tag/cover reads (2 MB cover cap); `local-cover://<sha256>` strict hex validation. |
| V6 Cryptography | yes | Reuse `hashlib.sha256`, `secrets.token_urlsafe`, `hmac`/`secrets.compare_digest` — never hand-roll crypto. |

### Known Threat Patterns for Stack
| Pattern | STRIDE | Standard Mitigation |
|---------|--------|---------------------|
| Symlink traversal reading `/etc/passwd` or outside music folders | Information Disclosure | `followlinks=False` + `resolved.is_relative_to(root_resolved)` for audio files and folder cover art. |
| Local cover path injected into `get_image()` | Information Disclosure | Opaque `local-cover://<64-hex-sha256>` resolved via `resolve_safe_cache_path(IMAGE_CACHE_DIR, ...)`. |
| Zip/memory bomb via malicious FLAC `PICTURE` or ID3v2 length | Denial of Service | Check length headers against `MAX_LOCAL_COVER_BYTES` (2 MB) and `MAX_TAG_BYTES` (8 MB) before allocating. |
| Subprocess argument injection via malicious filename starting with `-` | Tampering | Always pass `--` before file path in `mpv`/`ffplay`/`pw-play`/`paplay` with `shell=False`. |
| Cross-account data/outbox leakage | Elevation / Info Disclosure | Namespace outbox, stats, offsets, bookmarks, and in-memory caches by `profile_id`; redact all tokens in `backup.py` and `privacy.py`. |

## Assumptions Log

| # | Claim | Section | Risk if Wrong |
|---|-------|---------|---------------|
| A1 | SteamOS ships at least one of `mpv`, `ffplay`, `gst-launch-1.0`, `pw-play`, or `paplay` in `PATH`. | Standard Stack / Local Player | Low — D-03 already handles missing binaries gracefully with a clear toast/error; confirm actual installed binaries on the live Steam Machine during execution. |
| A2 | `mpv --input-ipc-server=<sock>` is supported with JSON commands (`set_property`, `get_property`, `seek`) on SteamOS's packaged `mpv` version. | Technical Area 2 | Low — standard `mpv` feature since 0.7; verify when testing on Steam Machine. |
| A3 | `window.SteamClient.User` / `CurrentUser` exposes the active Steam user in SteamOS GamepadUI CEF; fallback is `loginusers.vdf` `MostRecent=1`. | Technical Area 3F | Low — `loginusers.vdf` fallback works purely in Python without relying on CEF internals. |

## Open Questions

1. **Exact installed audio decoders on the live Steam Machine**
   - What we know: SteamOS typically includes PipeWire (`pw-play`) and GStreamer, while `mpv`/`ffplay` availability depends on host image/packages.
   - Recommendation: Probe `which mpv ffplay gst-launch-1.0 pw-play paplay` during Wave 1/live verification via `scripts/steam-machine-test.ps1 -VerifyOnly -RemoteCmd`. The fallback chain (`D-03`) handles any subset cleanly.

## Sources

### Primary (HIGH confidence — Verified In-Repo Files Read This Session)
- `py_modules/core/config.py:64-66,365-395,656-818` — `TOKENS_FILE`, `0o600` token helpers, v1→v2 migration
- `py_modules/core/storage.py:20-29,148-229,965-1220` — `SCHEMA_VERSION = 2`, tables, outbox API
- `py_modules/core/atomic_io.py:10-75` — `atomic_write_json(..., mode=0o600)`
- `py_modules/core/paths.py:7-33` — `resolve_safe_cache_path`
- `py_modules/core/privacy.py:27-259,351-400` — inventory, `factory_reset`, `export_diagnostics_zip`
- `py_modules/core/logging.py:49-88` — `redact_text`, `RedactingFilter`
- `py_modules/features/backup.py:36-43` — `REDACTED_SETTING_KEYS`
- `py_modules/integrations/images/proxy.py:15-158` — `IMAGE_CACHE_DIR`, LRU cache, `_validate_image_url`
- `py_modules/integrations/spotify/oauth_server.py:36-183` — PKCE/QR server & `_handle_oauth_callback`
- `py_modules/domains/audio/engine.py:75-250` — `_is_denied_ui_stream`, `_SPOTIFY_SINK_ALLOWLIST`
- `py_modules/domains/playback/fsm.py:13-299` — `PlaybackStateMachine`
- `py_modules/domains/playback/controls.py:89-140` — `control_playback`
- `py_modules/domains/playback/polling.py:50-163` — `_poll_playback`
- `py_modules/integrations/steam/vdf_parser.py:148-160` — pure-stdlib `parse_text_vdf()` with `_MAX_DEPTH` / `_MAX_VDF_BYTES` bounds
- `py_modules/contracts/rpc.py:253-382` & `scripts/codegen.py:18-409` — `RPC_SPECS` codegen pipeline
- `tests/contract/test_plugin_api.py:668-735` — 1:1 contract enforcement
- `src/features/settings/GeneralCategory.tsx`, `StorageDashboardCard.tsx`, `SystemStorageCategory.tsx`, `settingsRegistry.ts`
- `src/shared/components/Sidebar.tsx`, `src/contracts/types.ts:26-59`, `src/i18n/locales/` (9 locales)
- `pyproject.toml:1-74`, `vitest.config.ts:1-16`, `package.json:1-89`

### Tertiary (LOW confidence — Runtime Knowledge)
- SteamOS default availability of `mpv`/`ffplay`/`gst-launch-1.0` (flagged in Assumptions Log A1–A2).

## Metadata

**Confidence breakdown:**
- Standard stack: HIGH — zero external packages added; all existing modules inspected directly.
- Architecture: HIGH — every integration point grounded in actual file paths and line numbers.
- Pitfalls: HIGH — derived directly from existing guards (`_validate_image_url`, `_is_denied_ui_stream`, `RPC_SPECS` 1:1 test, `polling.py`).

**Research date:** 2026-12-13
**Valid until:** 2027-01-12 (30 days — stable pure-stdlib/in-repo architecture)
