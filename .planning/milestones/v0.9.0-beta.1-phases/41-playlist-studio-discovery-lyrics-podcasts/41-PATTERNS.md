# Phase 41: Playlist Studio, Discovery, Lyrics & Podcasts - Pattern Map

**Mapped:** 2026-12-13
**Files analyzed:** 25
**Analogs found:** 24 / 25

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/core/storage.py` (mod) | service | CRUD | `py_modules/core/storage.py` (self, v3→v4) | exact |
| `py_modules/contracts/settings.py` (mod) | config | transform | `py_modules/contracts/settings.py` (self) | exact |
| `py_modules/contracts/rpc.py` (mod) | config | request-response | `py_modules/contracts/rpc.py` (self) | exact |
| `py_modules/contracts/playback.py` (mod) | config | transform | `py_modules/contracts/playback.py` (self) | exact |
| `py_modules/domains/library/playlists.py` (mod) | service | CRUD | `py_modules/domains/library/playlists.py` (self) | exact |
| `py_modules/domains/library/audio_features.py` (new) | service | request-response | `py_modules/integrations/spotify/client.py` (`_fetch_netease_lyrics`) | role-match |
| `py_modules/domains/library/discovery.py` (mod) | service | batch | `py_modules/domains/library/discovery.py` (self) | exact |
| `py_modules/domains/playback/polling.py` (mod) | service | event-driven | `py_modules/domains/playback/polling.py` (self) | exact |
| `py_modules/integrations/spotify/client.py` (mod) | service | file-I/O | `py_modules/integrations/spotify/client.py` (self) | exact |
| `src/core/rpcClient.ts` (mod) | service | request-response | `src/core/rpcClient.ts` (self) | exact |
| `src/shared/components/CollectionActionModal.tsx` (mod) | component | event-driven | `src/shared/components/CollectionActionModal.tsx` (self) | exact |
| `src/shared/components/TrackFilterSortBar.tsx` (new) | component | transform | `src/features/library/PlaylistsTab.tsx` (lines 294–327, 915–923) | exact |
| `src/features/library/PlaylistCleanerModal.tsx` (new) | component | CRUD | `src/shared/components/CollectionActionModal.tsx` | role-match |
| `src/features/library/AudioFeaturesFilterModal.tsx` (new) | component | transform | `src/shared/components/CollectionActionModal.tsx` | role-match |
| `src/features/library/PlaylistsTab.tsx` (mod) | component | CRUD | `src/features/library/PlaylistsTab.tsx` (self) | exact |
| `src/features/library/LikedSongsTab.tsx` (mod) | component | CRUD | `src/features/library/PlaylistsTab.tsx` (filter/sort bar) | exact |
| `src/features/library/DiscoveryTab.tsx` (mod) | component | batch | `src/features/library/DiscoveryTab.tsx` (self) | exact |
| `src/features/playback/NowPlayingTab.tsx` (mod) | component | streaming | `src/features/playback/NowPlayingTab.tsx` (self) | exact |
| `src/features/playback/LyricsTab.tsx` (mod) | component | streaming | `src/features/playback/LyricsTab.tsx` (self) | exact |
| `src/features/settings/settingsRegistry.ts` (mod) | config | transform | `src/features/settings/settingsRegistry.ts` (self) | exact |
| `src/i18n/locales/*.ts` (mod, 9 locales) | config | transform | `src/i18n/types.ts` (mapped from `en.ts`) | exact |
| `tests/unit/test_storage_v4.py` (new) | test | CRUD | `tests/unit/test_storage_v3_profiles.py` | exact |
| `tests/unit/test_playlist_cleaner.py` (new) | test | CRUD | `tests/unit/test_storage_v3_profiles.py` | role-match |
| `tests/unit/test_audio_features.py` (new) | test | request-response | `tests/unit/test_storage_v3_profiles.py` | role-match |
| `scripts/cdp-tests/21-phase41-studio.mjs` (new) | test | event-driven | `scripts/cdp-tests/20-phase40-local-multi.mjs` | exact |

*(Note: `tests/unit/test_smart_shuffle_new_drops.py`, `tests/unit/test_chapters_netease_lyrics.py`, and `src/features/library/TrackFilterSortBar.test.ts` follow the same test analogs.)*

## Pattern Assignments

### `py_modules/core/storage.py` (service, CRUD — SQLite v3→v4 migration)

**Analog:** `py_modules/core/storage.py` (verified git-tracked)

**Schema version & profile isolation pattern** (lines 20–21, 97–110):
```python
SCHEMA_VERSION = 3  # Bump to 4 in Phase 41
DEFAULT_PROFILE_ID = "default"
...
    def get_active_profile_id(self) -> str:
        with self._lock:
            return self._active_profile_id

    def set_active_profile_id(self, profile_id: str | None) -> str:
        cleaned = profile_id.strip() if isinstance(profile_id, str) and profile_id.strip() else DEFAULT_PROFILE_ID
        with self._lock:
            self._active_profile_id = cleaned
            return self._active_profile_id

    def _resolve_profile_id(self, profile_id: str | None) -> str:
        if isinstance(profile_id, str) and profile_id.strip():
            return profile_id.strip()
        return self._active_profile_id
```

**Apply to Phase 41:**
- Bump `SCHEMA_VERSION = 3` → `4` and add `if current_version < 4:` creating `playlist_cleaner_snapshots`, `audio_features_cache`, `play_history` (+ 2 indexes), and `artist_releases_cache`.
- Scope `playlist_cleaner_snapshots`, `play_history`, and `artist_releases_cache` with `self._resolve_profile_id(profile_id)` under `self._lock`.

---

### `py_modules/domains/library/playlists.py` (service, CRUD — cleaner scan/clean/undo + smart shuffle)

**Analog:** `py_modules/domains/library/playlists.py` (verified git-tracked)

**Imports & `is_editable` pattern** (lines 3–12, 73–78):
```python
import contextlib
import secrets
import time
import urllib.error
import urllib.parse

from py_modules.core.config import SPOTIFY_CDP_PORT, _save_settings
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import get_active_storage
...
            owner_id = str((p.get("owner") or {}).get("id") or "")
            collaborative = bool(p.get("collaborative", False))
            if owner_id == "spotify":
                is_editable = False
            else:
                is_editable = bool(collaborative or (owner_id and current_user_id and owner_id == current_user_id))
```

**DELETE `/items` with `/tracks` fallback pattern** (lines 948–991):
```python
    item_obj: dict = {"uri": uri}
    if position is not None:
        item_obj["positions"] = [int(position)]

    try:
        try:
            await _exec(
                _spotify_api_request,
                f"playlists/{pid}/items",
                token,
                "DELETE",
                None,
                {"items": [item_obj]},
            )
            return {"ok": True}
        except urllib.error.HTTPError as e:
            if e.code not in (400, 403, 404):
                raise
            try:
                await _exec(
                    _spotify_api_request,
                    f"playlists/{pid}/tracks",
                    token,
                    "DELETE",
                    None,
                    {"tracks": [item_obj]},
                )
                return {"ok": True}
            except urllib.error.HTTPError as e2:
                ...
    except urllib.error.HTTPError as e:
        return {"ok": False, "error": _parse_spotify_error(e)}
    except Exception as e:
        return {"ok": False, "error": str(e)}
```

**Apply to Phase 41:**
- For `clean_playlist_tracks`: batch deletes in chunks of ≤100 items, track `snapshot_id` sequentially, persist removed items in `playlist_cleaner_snapshots`, return `{ok, undo_id, removed_count}`.
- Never drop `t is None` entries in `scan_playlist_issues`; preserve `position`, `is_playable`, `is_local`, and `snapshot_id`.

---

### `py_modules/domains/library/audio_features.py` (service, request-response — new)

**Analog:** `py_modules/integrations/spotify/client.py` lines 775–809 (`_fetch_netease_lyrics`, verified git-tracked)

**Pure-stdlib HTTPS request with explicit timeout & Bandit B310 comment** (lines 775–786):
```python
def _fetch_netease_lyrics(clean_title: str, artist: str) -> dict | None:
    try:
        query = urllib.parse.quote(f"{clean_title} {artist}".strip())
        search_url = f"https://music.163.com/api/search/get/web?s={query}&type=1&offset=0&total=true&limit=5"
        headers = {
            "User-Agent": "...",
            "Referer": "https://music.163.com",
        }
        req = urllib.request.Request(search_url, headers=headers)
        with urllib.request.urlopen(req, timeout=3.5) as resp:  # nosec B310 - constant https://music.163.com URL
            data = json.loads(resp.read().decode("utf-8", errors="ignore"))
```

**Apply to Phase 41:**
- Waterfall: SQLite `audio_features_cache` → Spotify `/v1/audio-features?ids=...` (chunks ≤100, catch HTTP 403 cleanly) → optional ReccoBeats `https://api.reccobeats.com/v1/audio-features?ids=...` (chunks ≤40, gated by `audio_features_external_fallback`, extract Spotify ID from `content[].href`).
- Include `# nosec B310 - constant https://api.reccobeats.com URL` and explicit `timeout=5.0`.

---

### `py_modules/domains/playback/polling.py` (service, event-driven — play history hook + podcast `description`)

**Analog:** `py_modules/domains/playback/polling.py` (verified git-tracked)

**Track-change hook & `is_spoken` metadata pattern** (lines 345–353, 380–409):
```python
    if track_id != self._poll_track_id:
        prev_track_id = self._poll_track_id
        self._poll_track_id = track_id
        storage = getattr(self, "_storage", None) or get_active_storage()
        if storage is not None and hasattr(storage, "flush_all_coalesced"):
            try:
                storage.flush_all_coalesced(reason="track_change")
            except Exception as exc:
                decky.logger.debug("Track-change coalesced flush failed: %s", exc)
...
        if is_spoken:
            show = item.get("show") or item.get("audiobook") or {}
            artist = show.get("name") or "Unknown"
            album_name = ""
            images = item.get("images") or show.get("images") or []
...
        meta = {
            "track_id": track_id,
            ...
            "media_type": media_type,
        }
        self._track_meta = meta
        await decky.emit("track_metadata", meta)
```

**Apply to Phase 41:**
- At line 348, also call `storage.record_track_play(track_id=track_id, track_uri=item.get("uri", ""), profile_id=...)` wrapped in `try/except`.
- Inside `if is_spoken:`, extract `description = str(item.get("description") or item.get("html_description") or "")` and include `"description": description` in `meta`.

---

### `py_modules/integrations/spotify/client.py` (service, file-I/O — NetEase `klyric`/`tlyric`)

**Analog:** `py_modules/integrations/spotify/client.py` (verified git-tracked)

**`.lrc` metadata tag serialization/deserialization** (lines 437–497):
```python
def _format_lrc_content(
    title: str,
    artist: str,
    source: str,
    synced_lyrics: str | None,
    plain_lyrics: str | None,
    romalrc: str = "",
) -> str:
    ...
    if romalrc and isinstance(romalrc, str) and romalrc.strip():
        lines.append(f"[deckify-romalrc:{json.dumps(romalrc)}]")
```
```python
            elif tag_key == "deckify-romalrc" and tag_val:
                try:
                    decoded = json.loads(tag_val)
                    if isinstance(decoded, str):
                        romalrc = decoded
                except Exception:  # nosec B110 - optional romalrc base64 decode fallback
                    pass
```

**Existing NetEase request already fetches `kv=-1&tv=-1&rv=-1`** (lines 794–807):
```python
        lyric_url = f"https://music.163.com/api/song/lyric?os=pc&id={song_id}&lv=-1&kv=-1&tv=-1&rv=-1"
        l_req = urllib.request.Request(lyric_url, headers=headers)
        with urllib.request.urlopen(l_req, timeout=3.5) as l_resp:  # nosec B310 - constant https://music.163.com URL
            l_data = json.loads(l_resp.read().decode("utf-8", errors="ignore"))

        lrc_text = (l_data.get("lrc") or {}).get("lyric", "")
        if not lrc_text:
            return None
        romalrc = (l_data.get("romalrc") or {}).get("lyric", "")
```

**Apply to Phase 41:**
- Extract `klyric = (l_data.get("klyric") or {}).get("lyric", "")` and `tlyric = (l_data.get("tlyric") or {}).get("lyric", "")` right after line 802.
- Serialize/parse `[deckify-klyric:<json>]` and `[deckify-tlyric:<json>]` mirroring `deckify-romalrc`. Zero extra network requests.

---

### `py_modules/contracts/rpc.py` & `py_modules/contracts/settings.py` (config)

**Analog:** Self (verified git-tracked)

**Contract pattern** (`rpc.py` lines 21–28):
```python
@contract(passthrough=False)
@dataclass
class StartEngineResult:
    """Result from start_librespot."""

    ok: bool
    error: str | None = None
    pid: int | None = None
```

**Settings pattern** (`settings.py` lines 13–26):
```python
@contract(passthrough=False)
@dataclass
class AudioSettings:
    ...
    audio_backend: Annotated[
        Literal["librespot", "spotify_client"],
        FieldMeta(options=("librespot", "spotify_client"), description="..."),
    ] = "librespot"
```

**Apply to Phase 41:**
- Add `SettingsV2` fields: `audio_features_badges_enabled: bool = True`, `audio_features_key_format: Literal["standard", "camelot"] = "standard"`, `audio_features_external_fallback: bool = False`, `lyrics_karaoke_enabled: bool = True`, `lyrics_translation_enabled: bool = False`.
- Add `RpcMethodSpec` entries and run `npm run codegen` / `npm run codegen:check`.

---

### `src/shared/components/CollectionActionModal.tsx` (component, event-driven)

**Analog:** `src/shared/components/CollectionActionModal.tsx` (verified git-tracked)

**Editable-playlist action gating** (lines 198–209):
```tsx
      {isEditablePlaylist && (
        <InteractiveRow onClick={() => { onEditPlaylist?.(collection); onClose(); }} style={{ gap: 10 }}>
          <FaEdit size={12} />
          <span>Edit Playlist Details</span>
        </InteractiveRow>
      )}
```

**Apply to Phase 41:**
- Add `onCleanPlaylist?: (collection: CollectionActionItem) => void;` prop and render `"Clean Duplicates & Dead Tracks"` right next to `"Edit Playlist Details"` gated by `isEditablePlaylist`.

---

### `src/shared/components/TrackFilterSortBar.tsx` (new) + `PlaylistsTab.tsx` / `LikedSongsTab.tsx`

**Analog:** `src/features/library/PlaylistsTab.tsx` lines 294–327, 915–923, 1234–1239 (verified git-tracked)

**Sort definitions & filter bar** (`PlaylistsTab.tsx` lines 294, 309–327):
```tsx
export type PlaylistTrackSort = "custom" | "title" | "artist" | "album" | "duration" | "added_at";
...
const TRACK_SORT_COMPARATORS: Record<
  Exclude<PlaylistTrackSort, "custom">,
  (a: TrackItem, b: TrackItem) => number
> = {
  title: (a, b) => (a.name || "").localeCompare(b.name || "", undefined, { sensitivity: "base" }),
  artist: (a, b) => (a.artist || "").localeCompare(b.artist || "", undefined, { sensitivity: "base" }),
  album: (a, b) => (a.album || "").localeCompare(b.album || "", undefined, { sensitivity: "base" }),
  duration: (a, b) => (a.duration_ms || 0) - (b.duration_ms || 0),
  added_at: (a, b) => (b.added_at ? Date.parse(b.added_at) || 0 : 0) - (a.added_at ? Date.parse(a.added_at) || 0 : 0),
};
```

**Bug to fix per D-07** (`PlaylistsTab.tsx` lines 1234–1239):
```tsx
  useEffect(() => {
    setTrackFilter("");
    setTrackMetaFilter("all");
    setTrackSortBy("custom");  // REMOVE: remember sort order per session
    setEditingPlaylist(null);
  }, [activePlaylistId, setTrackFilter, setTrackMetaFilter, setTrackSortBy, setEditingPlaylist]);
```

**Session-memory pattern:** Mirror `src/features/settings/settingsRegistry.ts` lines 38–50 (module-level `let last...`).
**Input rule:** Never pass `autoFocus` on `TextField`.

---

### `src/features/playback/LyricsTab.tsx` & `src/features/playback/NowPlayingTab.tsx` (components, streaming)

**Analog:** Self (verified git-tracked)

**Horizontal toggle toolbar pattern** (`LyricsTab.tsx` lines 69–79):
```tsx
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}
    >
      <InteractiveRow
        onClick={() => onNudgeOffset?.(-500)}
        style={{ minHeight: 36, padding: "8px 12px", fontSize: 12, fontWeight: 700, background: "rgba(255,255,255,0.08)", borderRadius: 12 }}
      >
        <FaMinus size={10} style={{ marginRight: 4 }} />
        -0.5s
      </InteractiveRow>
```

**`ProgressScrubBar` pattern** (`NowPlayingTab.tsx` lines 287–291, 305–308):
```tsx
export const ProgressScrubBar: FC<ProgressScrubBarProps> = ({ durationMs, currentPositionMs, clockController, handleSeekDelta, onSeekPlayback }) => {
  const livePositionMs = useClockPosition(
    clockController as Pick<PlaybackClockController, "positionMs" | "subscribe"> | null | undefined,
    currentPositionMs,
  );
```

**Apply to Phase 41:**
- `LyricsTab.tsx`: add compact Karaoke & Translation toggles to `LyricsNudgeToolbar`. Do **NOT** modify `DeckifyOverlay`.
- `NowPlayingTab.tsx`: add optional `chapters?: PodcastChapter[]` prop to `ProgressScrubBar` (render vertical markers with `pointerEvents: "none"`), plus BPM/Energy/Key pill badges in a `flow-children="horizontal"` row.

---

### `tests/unit/test_storage_v4.py` & `scripts/cdp-tests/21-phase41-studio.mjs` (tests)

**Analogs:**
- Python: `tests/unit/test_storage_v3_profiles.py` lines 22–60 (build prior-schema SQLite DB, run `StorageService(str(db_path))`, assert tables & `profile_id` isolation).
- CDP: `scripts/cdp-tests/20-phase40-local-multi.mjs` lines 1–70 (`export const name = "21-phase41-studio"`, `export async function run(ctx)`, assert `flow-children="row" === 0`, no `autoFocus`, zero raw `https://i.scdn.co/` URLs, read-only on real library).

## Shared Patterns

### Controller Navigation (`flow-children="horizontal"`)
**Source:** `src/features/library/LikedSongsTab.tsx` line 69, `src/features/playback/LyricsTab.tsx` line 70
**Apply to:** All horizontal pill/button groups (cleaner toggles, filter/sort bar, BPM/Energy/Key badges, Karaoke/Translation toggles, Smart Shuffle button). Never use `flow-children="row"`.

### Multi-Account `profile_id` Namespacing
**Source:** `py_modules/core/storage.py` lines 101–110
**Apply to:** `playlist_cleaner_snapshots`, `play_history`, `artist_releases_cache`.

### Error Handling & Graceful Degradation
**Source:** `py_modules/domains/library/playlists.py` lines 988–991
**Apply to:** All new RPC handlers return `{"ok": False, "error": ...}` rather than raising unhandled exceptions; audio-features lookup hides badges silently when all sources return empty/403.

### Rate-Limit & Circuit-Breaker Safety
**Source:** `py_modules/integrations/spotify/client.py` (`TokenBucketScheduler`, `PRIORITY_BACKGROUND = 2`)
**Apply to:** `discovery.py` New Drops incremental artist scanning.

### 9-Locale i18n
**Source:** `src/i18n/types.ts` (derived from `src/i18n/locales/en.ts`)
**Apply to:** All new Phase 41 user-facing strings across all 9 locales (`en`, `nl`, `de`, `fr`, `es`, `ja`, `zh-CN`, `ko`, `pt-BR`).

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| Podcast chapter regex parser (inside `NowPlayingTab.tsx` or helper) | utility | transform | No timestamp/chapter parser exists yet — use the regex and ≥2-chapter guard from `41-RESEARCH.md` section 5 |

## Metadata

**Analog search scope:** `py_modules/core/`, `py_modules/contracts/`, `py_modules/domains/library/`, `py_modules/domains/playback/`, `py_modules/integrations/spotify/`, `src/core/`, `src/shared/components/`, `src/features/library/`, `src/features/playback/`, `src/features/settings/`, `tests/unit/`, `scripts/cdp-tests/`
**Files scanned:** 14 read in full or targeted line ranges; 18+ verified via `git ls-files`
**Pattern extraction date:** 2026-12-13
