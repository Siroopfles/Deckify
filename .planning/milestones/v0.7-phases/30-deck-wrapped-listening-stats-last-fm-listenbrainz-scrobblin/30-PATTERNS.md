# Phase 30: "Deck Wrapped" Listening Stats & Profile Backup - Pattern Map

**Mapped:** 2026-12-02
**Files analyzed:** 17 (8 new, 9 modified)
**Analogs found:** 17 / 17

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/stats.py` | service | file-I/O + transform | `py_modules/lyrics_offsets.py` | exact |
| `py_modules/backup.py` | service | file-I/O + transform | `py_modules/lyrics_offsets.py` | exact |
| `py_modules/common.py` | config + utility | file-I/O | `py_modules/common.py` (in-place) | exact |
| `main.py` | controller | event-driven + request-response | `main.py` (in-place) | exact |
| `src/types.ts` | model | transform | `src/types.ts` (in-place) | exact |
| `src/components/common/Sidebar.tsx` | component | navigation | `src/components/common/Sidebar.tsx` (in-place) | exact |
| `src/components/DeckifyExpandedModal.tsx` | component | routing | `src/components/DeckifyExpandedModal.tsx` (in-place) | exact |
| `src/components/tabs/StatsTab.tsx` | component | request-response + CRUD | `src/components/tabs/DiscoveryTab.tsx` | exact |
| `src/components/tabs/BackupManagerCard.tsx` | component | request-response + CRUD | `src/components/tabs/ChordBindingsCard.tsx` | exact |
| `src/components/tabs/SettingsTab.tsx` | component | CRUD | `src/components/tabs/SettingsTab.tsx` (in-place) | exact |
| `tests/test_stats.py` | test | file-I/O + transform | `tests/test_lyrics_2.py` | exact |
| `tests/test_backup.py` | test | file-I/O + transform | `tests/test_lyrics_2.py` | exact |
| `src/components/tabs/StatsTab.test.tsx` | test | component | `src/components/tabs/SoundtracksTab.test.tsx` | exact |
| `src/components/common/Sidebar.test.tsx` | test | component | `src/components/common/Sidebar.test.tsx` (in-place) | exact |
| `src/components/tabs/SettingsTab.test.tsx` | test | component | `src/components/tabs/SettingsTab.test.tsx` (in-place) | exact |
| `scripts/cdp-tests/11-stats-and-backup.mjs` | test | event-driven | `scripts/cdp-tests/09-discovery-and-library.mjs` | exact |
| `scripts/cdp-tests/02-tabs-and-dpad.mjs` | test | event-driven | `scripts/cdp-tests/02-tabs-and-dpad.mjs` (in-place) | exact |

## Pattern Assignments

### `py_modules/stats.py` (service, file-I/O + transform)

**Analog:** `py_modules/lyrics_offsets.py`

**Imports & `DECK_HOME` path pattern** (`py_modules/lyrics_offsets.py` lines 1-11):
```python
import json
import os
import threading

from py_modules.common import DECK_HOME

LYRICS_OFFSETS_FILE = os.path.join(DECK_HOME, ".config", "deckify", "lyrics_offsets.json")

_OFFSETS_LOCK = threading.Lock()
```
Use `DECK_HOME` (never `os.path.expanduser("~")`, because Decky Loader runs `main.py` as `root`), and protect state/disk access with a `threading.Lock()`.

**Atomic JSON persistence pattern** (`py_modules/lyrics_offsets.py` lines 81-95):
```python
        parent = os.path.dirname(path)
        if parent:
            os.makedirs(parent, exist_ok=True)
        tmp_path = f"{path}.{os.getpid()}.tmp"
        try:
            with open(tmp_path, "w", encoding="utf-8") as f:
                json.dump(offsets, f, indent=2, sort_keys=True)
            os.replace(tmp_path, path)
        except Exception:
            if os.path.exists(tmp_path):
                try:
                    os.remove(tmp_path)
                except OSError:
                    pass
            raise
```
Also apply `0o600` file permissions matching `py_modules/common.py` lines 559-565 (`os.open(..., 0o600)` / `os.chmod(target_file, 0o600)`).

---

### `py_modules/backup.py` (service, file-I/O + transform)

**Analog:** `py_modules/lyrics_offsets.py` + `py_modules/common.py`

**`0o600` secure file write pattern** (`py_modules/common.py` lines 556-565):
```python
def _save_settings_impl(settings: dict, settings_file: str | None = None) -> None:
    target_file = settings_file or SETTINGS_FILE
    os.makedirs(os.path.dirname(target_file), exist_ok=True)
    fd = os.open(target_file, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(settings, f, indent=2)
    try:
        os.chmod(target_file, 0o600)
    except OSError:
        pass
```

**Secret redaction pattern** (`main.py` lines 84-89 & 939):
```python
_INTERNAL_SETTING_KEYS = frozenset({
    "access_token",
    "refresh_token",
    "token_expires_at",
    "active_game_override_snapshot",
})
...
return {k: v for k, v in self._settings.items() if k not in _INTERNAL_SETTING_KEYS}
```
Extend redaction in `backup.py` to also strip `"spotify_client_id"` (D-12) and `"spotify_folder_tree"` on export, and preserve current device credentials on Replace/Merge import.

**Validation / clamping pattern** (`main.py` lines 92-104 & `py_modules/lyrics_offsets.py` lines 50-95):
- Reuse `py_modules.common._load_settings` / sanitizers, `main._validate_eq_bands` (or shared helper), `SoundtrackManager._sanitize_profile`, and `py_modules.lyrics_offsets.set_track_offset`.

---

### `py_modules/common.py` (config + utility, file-I/O)

**Analog:** `py_modules/common.py` (in-place)

**`DEFAULT_SETTINGS` entry pattern** (`py_modules/common.py` lines 120-185):
```python
DEFAULT_SETTINGS = {
    ...
    "gamepad_chords_enabled": True,
    "silent_banner_enabled": True,
    ...
}
```
Add `"stats_tracking_enabled": True` to `DEFAULT_SETTINGS` and coerce boolean in `_load_settings`.

---

### `main.py` (controller, event-driven + request-response)

**Analog:** `main.py` (in-place)

**`_unload` cleanup pattern** (`main.py` lines 277-310):
```python
    async def _unload(self):
        decky.logger.info("Deckify unloading")
        ...
        if getattr(self, "_soundtrack_manager", None):
            self._soundtrack_manager.cancel_all()
```
Flush `self._stats_tracker.flush()` during `_unload` so dirty monotonic playback deltas are never lost on plugin reload/shutdown.

**`_poll_playback` hook pattern** (`main.py` lines 2366-2428):
- Call `self._stats_tracker.on_playback_stopped()` when `prefetched_cdp_state` reports idle (line 2373) and when 204 No Content transitions `_poll_play_state` to `None` (line 2420).
- Call `self._stats_tracker.record_tick(...)` on active playback state updates with `is_playing`, `track_id`, `track_meta`, `active_game_app_id=self._soundtrack_manager._active_game_app_id`, and `enabled=bool(self._settings.get("stats_tracking_enabled", True))`.

**RPC delegation pattern** (`main.py` lines 1604-1613):
```python
    async def get_recently_played(self, limit: int = 30) -> dict:
        return await rpc_library.get_recently_played(self, limit)

    async def get_discovery_feed(
        self,
        time_range: str = "medium_term",
        force_refresh: bool = False,
    ) -> dict:
        return await rpc_library.get_discovery_feed(self, time_range, force_refresh)
```
Expose `get_listening_stats`, `reset_listening_stats`, `create_profile_backup`, `list_profile_backups`, `restore_profile_backup`, and `delete_profile_backup` running blocking file I/O via `await _exec(...)` and returning `{ "ok": bool, ... }`.

---

### `src/types.ts` (model, transform)

**Analog:** `src/types.ts` (in-place)

**`ViewMode` & `ALL_MODES` pattern** (`src/types.ts` lines 4-35):
```typescript
export type ViewMode =
  | "now_playing"
  ...
  | "recent"
  | "episodes"
  | "search"
  ...
  | "engine";

export const ALL_MODES: ViewMode[] = [
  ...
];
```
Add `"stats"` to both `ViewMode` and `ALL_MODES`, add `stats_tracking_enabled?: boolean` to `DeckifySettings` / `StatusResponse`, and define `StatsTimeRange` (`"week" | "month" | "all_time"`), `ListeningStatsResponse`, and `ProfileBackupEntry` interfaces.

---

### `src/components/common/Sidebar.tsx` (component, navigation)

**Analog:** `src/components/common/Sidebar.tsx` (in-place)

**Library navigation section pattern** (`src/components/common/Sidebar.tsx` lines 123-131):
```tsx
          <div style={{ fontSize: 10, fontWeight: 700, opacity: 0.4, padding: "8px 8px 4px", textTransform: "uppercase", letterSpacing: 0.8 }}>Library</div>
          <SidebarBtn id="discovery" label="Discovery" icon={<FaCompass size={12} />} active={mode === "discovery"} onSelect={onSelectMode} />
          <SidebarBtn id="playlists" label="Playlists" icon={<FaFolder size={12} />} active={mode === "playlists"} onSelect={onSelectMode} />
          <SidebarBtn id="liked" label="Liked Songs" icon={<FaHeart size={12} />} active={mode === "liked"} onSelect={onSelectMode} />
          <SidebarBtn id="albums" label="Albums" icon={<FaCompactDisc size={12} />} active={mode === "albums"} onSelect={onSelectMode} />
          <SidebarBtn id="artists" label="Artists" icon={<FaUser size={12} />} active={mode === "artists"} onSelect={onSelectMode} />
          <SidebarBtn id="recent" label="Recently Played" icon={<FaHistory size={12} />} active={mode === "recent"} onSelect={onSelectMode} />
          <SidebarBtn id="episodes" label="Podcasts" icon={<FaPodcast size={12} />} active={mode === "episodes"} onSelect={onSelectMode} />
```
Add `<SidebarBtn id="stats" label="Deck Wrapped" icon={<FaChartBar size={12} />} active={mode === "stats"} onSelect={onSelectMode} />` under Library (per D-01).

---

### `src/components/DeckifyExpandedModal.tsx` (component, routing)

**Analog:** `src/components/DeckifyExpandedModal.tsx` (in-place)

**Tab routing pattern** (`src/components/DeckifyExpandedModal.tsx` lines 2514-2524):
```tsx
              {mode === "recent" && (
                <RecentTab
                  recentlyPlayed={recentlyPlayed}
                  loadingContent={loadingContent}
                  onPlayTrack={handlePlayTrack}
                  onToggleLike={handleToggleLike}
                  onOpenActions={(t) => setActionTrack(t)}
                  onFocusTrack={(t) => { focusedTrackRef.current = t; }}
                />
              )}
```
Render `{mode === "stats" && (<StatsTab ... />)}` passing `onPlayTrack={handlePlayTrack}`, `onToggleLike={handleToggleLike}`, `onOpenActions={(t) => setActionTrack(t)}`, `onFocusTrack={(t) => { focusedTrackRef.current = t; }}`, `onOpenArtist={handleOpenArtist}`, and `onOpenShow={handleOpenShow}` — keeping stats state inside `StatsTab.tsx` so `DeckifyExpandedModal` hook slot indices remain untouched.

---

### `src/components/tabs/StatsTab.tsx` (component, request-response + CRUD)

**Analog:** `src/components/tabs/DiscoveryTab.tsx` + `src/components/tabs/RecentTab.tsx`

**Backend RPC binding & timeframe constants pattern** (`src/components/tabs/DiscoveryTab.tsx` lines 19-31):
```tsx
const backendGetDiscoveryFeed = callable<[DiscoveryTimeRange, boolean?], DiscoveryFeedResponse>(
  "get_discovery_feed"
);
...
const TIME_RANGES: { id: DiscoveryTimeRange; label: string }[] = [
  { id: "short_term", label: "4 Weeks" },
  { id: "medium_term", label: "6 Months" },
  { id: "long_term", label: "All Time" },
];
```

**Horizontal filter bar pattern** (`RESEARCH.md` lines 256-274, matching `DiscoveryTab.tsx` horizontal `Focusable`):
```tsx
<Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexShrink: 0 }}>
  {(["week", "month", "all_time"] as const).map((range) => (
    <DialogButton
      key={range}
      onClick={() => setTimeRange(range)}
      style={{
        width: "auto",
        minWidth: "auto",
        padding: "6px 14px",
        fontSize: 12,
        background: timeRange === range ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.08)",
        color: timeRange === range ? "#000" : "#fff",
        fontWeight: timeRange === range ? 700 : 500,
      }}
    >
      {range === "week" ? "Week" : range === "month" ? "Month" : "All Time"}
    </DialogButton>
  ))}
</Focusable>
```

**Interactive track list pattern** (`src/components/tabs/RecentTab.tsx` lines 31-44):
```tsx
        <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 3 }}>
          {recentlyPlayed.map((t, idx) => (
            <TrackRowItem
              key={t.id || t.uri || idx}
              track={t}
              index={idx}
              allTracks={recentlyPlayed}
              onPlayTrack={onPlayTrack}
              onToggleLike={onToggleLike}
              onOpenActions={onOpenActions}
              onFocus={onFocusTrack}
            />
          ))}
        </Focusable>
```

**Reset Stats confirmation modal:** Copy the `SettingsTab.tsx` lines 399-495 confirmation modal pattern (initial focus on `"Cancel"` via `requestAnimationFrame`, `vgp_oncancel` + `onCancelButton`, focus restoration on unmount).

---

### `src/components/tabs/BackupManagerCard.tsx` (component, request-response + CRUD)

**Analog:** `src/components/tabs/ChordBindingsCard.tsx` + `src/components/tabs/SettingsTab.tsx` (lines 399-495)

**Props & extracted Settings card pattern** (`src/components/tabs/ChordBindingsCard.tsx` lines 1-26):
```tsx
import { FC, useEffect, useRef, useState } from "react";
import { DialogButton, Focusable, ToggleField } from "@decky/ui";
...
export interface ChordBindingsCardProps {
  silentBannerEnabled: boolean;
  ...
}
```
Extract `BackupManagerCard` as its own component imported by `SettingsTab.tsx` (matching `ChordBindingsCard` at `SettingsTab.tsx:2543`), with `callable` RPCs for `create_profile_backup`, `list_profile_backups`, `restore_profile_backup`, and `delete_profile_backup`, plus a Replace vs Merge confirmation modal focusing `"Cancel"` initially.

---

### `src/components/tabs/SettingsTab.tsx` (component, CRUD)

**Analog:** `src/components/tabs/SettingsTab.tsx` (in-place)

**Confirmation modal with `Cancel` initial focus & `vgp_oncancel`** (`src/components/tabs/SettingsTab.tsx` lines 403-495):
```tsx
  useEffect(() => {
    previousFocusRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target = modalRef.current?.querySelector('button, [tabindex="0"]') as HTMLElement | null;
            target?.focus?.();
          })
        : 0;
    ...
  }, [onCancel]);
```
Add `stats_tracking_enabled` `ToggleField` and render `<BackupManagerCard onRefreshStatus={onRefreshStatus} showToast={showToast} />`.

---

### `tests/test_stats.py` and `tests/test_backup.py` (test, file-I/O + transform)

**Analog:** `tests/test_lyrics_2.py`

**`decky` mock & `tempfile.TemporaryDirectory` pattern** (`tests/test_lyrics_2.py` lines 9-22):
```python
with patch.dict("sys.modules", {"decky": SimpleNamespace(
    DECKY_PLUGIN_SETTINGS_DIR=tempfile.gettempdir(),
    DECKY_PLUGIN_DIR=tempfile.gettempdir(),
    DECKY_PLUGIN_RUNTIME_DIR=tempfile.gettempdir(),
    logger=Mock(),
    emit=AsyncMock(),
)}):
    from py_modules import common, lyrics_offsets, spotify
```
Use `tempfile.TemporaryDirectory()` and `patch.object(...)` on `STATS_FILE` / `BACKUPS_DIR` / `SETTINGS_FILE` / `LYRICS_OFFSETS_FILE` so tests never touch real `~/.config/deckify/`.

---

### `src/components/tabs/StatsTab.test.tsx` (test, component)

**Analog:** `src/components/tabs/SoundtracksTab.test.tsx`

**Vitest `@decky/api`, `@decky/ui`, `react-icons/fa`, and JSX runtime mock pattern** (`src/components/tabs/SoundtracksTab.test.tsx` lines 8-70):
```tsx
vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    if (name === "get_installed_games") return (...args: any[]) => mockGetInstalledGames(...args);
    ...
    return vi.fn().mockResolvedValue({ ok: true });
  },
}));
...
vi.mock("react/jsx-runtime", () => ({
  jsx: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
  jsxs: (type: any, props: any, key: any) => ({
    type,
    props: { ...props, ...(key !== undefined ? { key } : {}) },
  }),
}));
```

---

### `src/components/common/Sidebar.test.tsx` & `src/components/tabs/SettingsTab.test.tsx` (test, component)

**Analog:** In-place extensions

- `Sidebar.test.tsx`: Add `FaChartBar: Icon` to the `react-icons/fa` mock (lines 26-45) and assert `"Deck Wrapped"` (`"stats"`) renders under `Library`.
- `SettingsTab.test.tsx`: Test `stats_tracking_enabled` toggle and `BackupManagerCard` Create / Restore (Replace vs Merge) / Delete flows.

---

### `scripts/cdp-tests/11-stats-and-backup.mjs` & `02-tabs-and-dpad.mjs` (test, event-driven)

**Analog:** `scripts/cdp-tests/09-discovery-and-library.mjs`

**CDP tab & pill click pattern** (`scripts/cdp-tests/09-discovery-and-library.mjs` lines 5-27):
```javascript
export async function run(ctx) {
  await ctx.ensureModalOpen();
  await ctx.clickSidebarTab("Discovery");
  await sleep(800);
  ...
```
In `02-tabs-and-dpad.mjs`, add `"Deck Wrapped"` to `ALL_TABS` (lines 17-32). In `11-stats-and-backup.mjs`, verify `"Deck Wrapped"` renders Week / Month / All Time pills, Music vs Podcasts vs Game Pairings sections, and `Settings` renders `BackupManagerCard` controls.

## Shared Patterns

### Atomic `0o600` JSON Persistence
**Source:** `py_modules/lyrics_offsets.py` (lines 74-95) & `py_modules/common.py` (lines 556-565)
**Apply to:** `py_modules/stats.py`, `py_modules/backup.py`
Always resolve paths via `DECK_HOME` (never `os.path.expanduser("~")`), write to a temp file or `os.open(..., 0o600)`, and atomically `os.replace` under a `threading.Lock`.

### Steam CEF CSP Image Proxy
**Source:** `src/components/common/DeckifyImage.tsx` & `py_modules/vdf_parser.py`
**Apply to:** `src/components/tabs/StatsTab.tsx`
All external Spotify CDN (`i.scdn.co`) and Steam CDN (`cdn.cloudflare.steamstatic.com`) URLs must render via `<DeckifyImage>`, while Non-Steam local grid `data:image/...` URIs from `vdf_parser.get_installed_games()` can render directly.

### GamepadUI Horizontal Focus & Confirmation Modals
**Source:** `src/components/tabs/SettingsTab.tsx` (lines 399-495) & `src/components/tabs/DiscoveryTab.tsx`
**Apply to:** `src/components/tabs/StatsTab.tsx`, `src/components/tabs/BackupManagerCard.tsx`
Horizontal filter bars and modal button rows MUST use `<Focusable flow-children="horizontal">` with `width: "auto"` / `minWidth: "auto"` / `flexShrink: 0` on `DialogButton`s. Confirmation modals MUST focus `"Cancel"` initially, handle `B` via `onCancelButton` + `vgp_oncancel`, and restore previous focus on close.

## No Analog Found

All 17 files have direct, verified, git-tracked analogs in the repository.

## Metadata

**Analog search scope:** `py_modules/`, `src/components/tabs/`, `src/components/common/`, `tests/`, `scripts/cdp-tests/`, `main.py`, `src/types.ts`
**Files scanned:** 17
**Pattern extraction date:** 2026-12-02
