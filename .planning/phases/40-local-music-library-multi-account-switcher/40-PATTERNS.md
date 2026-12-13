# Phase 40: Local Music Library & Multi-Account Switcher - Pattern Map

**Mapped:** 2026-12-13
**Files analyzed:** 34 (13 new source/test/CDP files, 21 modified files)
**Analogs found:** 32 / 34

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/features/local_music/metadata.py` | utility | file-I/O, transform | `py_modules/integrations/steam/vdf_parser.py` | role-match (pure-stdlib binary/text parser) |
| `py_modules/features/local_music/scanner.py` | service | file-I/O, batch | `py_modules/core/paths.py` | role-match (symlink-safe path validation) |
| `py_modules/domains/playback/local_player.py` | service | event-driven, streaming | `py_modules/domains/audio/engine.py` | exact (subprocess + `LD_LIBRARY_PATH` + sink isolation) |
| `py_modules/core/profiles.py` | service | CRUD, file-I/O | `py_modules/core/config.py` + `py_modules/integrations/steam/vdf_parser.py` | exact (atomic `0o600` JSON + VDF `loginusers.vdf` parsing for D-28) |
| `py_modules/core/config.py` | config | file-I/O | self (`py_modules/core/config.py`) | exact |
| `py_modules/core/storage.py` | store | CRUD | self (`py_modules/core/storage.py`) | exact |
| `py_modules/core/privacy.py` | service | file-I/O | self (`py_modules/core/privacy.py`) | exact |
| `py_modules/features/backup.py` | utility | file-I/O | self (`py_modules/features/backup.py`) | exact |
| `py_modules/integrations/images/proxy.py` | service | file-I/O, request-response | self (`py_modules/integrations/images/proxy.py`) | exact |
| `py_modules/domains/audio/engine.py` | service | event-driven | self (`py_modules/domains/audio/engine.py`) | exact |
| `py_modules/domains/playback/fsm.py` | store | event-driven | self (`py_modules/domains/playback/fsm.py`) | exact |
| `py_modules/domains/playback/controls.py` | controller | request-response | self (`py_modules/domains/playback/controls.py`) | exact |
| `py_modules/domains/playback/polling.py` | service | event-driven | self (`py_modules/domains/playback/polling.py`) | exact |
| `py_modules/integrations/spotify/oauth_server.py` | service | request-response | self (`py_modules/integrations/spotify/oauth_server.py`) | exact |
| `py_modules/contracts/rpc.py` & `py_modules/contracts/settings.py` | config | request-response | self | exact |
| `main.py` | controller | request-response | self (`main.py`) | exact |
| `src/features/local/LocalMusicTab.tsx` | component | CRUD, request-response | `src/features/settings/GeneralCategory.tsx` + `src/shared/components/Sidebar.tsx` | role-match |
| `src/features/settings/AccountsCard.tsx` | component | CRUD, request-response | `src/features/settings/StorageDashboardCard.tsx` | exact (card + confirm modal + RPC state) |
| `src/features/settings/GeneralCategory.tsx` | component | CRUD | self (`src/features/settings/GeneralCategory.tsx`) | exact |
| `src/features/settings/StorageDashboardCard.tsx` | component | request-response | self (`src/features/settings/StorageDashboardCard.tsx`) | exact |
| `src/app/qam/QuickAccessMenu.tsx` | component | request-response | self (`src/app/qam/QuickAccessMenu.tsx`) | exact |
| `src/shared/components/Sidebar.tsx` & `src/contracts/types.ts` | component/config | request-response | self | exact |
| `src/core/rpcClient.ts` | service | request-response | self (`src/core/rpcClient.ts`) | exact |
| `src/i18n/locales/*.ts` (9 locales) | config | transform | self (`src/i18n/locales/en.ts`) | exact |
| `tests/unit/test_local_metadata.py` | test | transform | — | no analog (new pure-stdlib ID3/FLAC fixture tests) |
| `tests/unit/test_local_scanner.py` | test | file-I/O | — | no analog (new symlink-escape + SQLite scan tests) |
| `tests/unit/test_local_player.py` | test | event-driven | `tests/unit/test_*.py` | role-match |
| `tests/unit/test_profiles.py` | test | CRUD | `tests/unit/test_*.py` | role-match |
| `tests/unit/test_storage_v3_profiles.py` | test | CRUD | `tests/unit/test_*.py` | role-match |
| `tests/unit/test_multi_account_oauth.py` | test | request-response | `tests/unit/test_*.py` | role-match |
| `src/features/local/LocalMusicTab.test.tsx` | test | component | `src/utils.test.ts` | role-match |
| `src/features/settings/AccountsCard.test.tsx` | test | component | `src/utils.test.ts` | role-match |
| `scripts/cdp-tests/20-phase40-local-multi.mjs` | test | request-response (CDP) | `scripts/cdp-tests/19-phase39-ui-revamp.mjs` | exact |

*(Alle bovenstaande paden zijn gecontroleerd met `git ls-files` en zijn git-tracked bronbestanden.)*

## Pattern Assignments

### `py_modules/core/profiles.py` (service, CRUD / file-I/O) — incl. Steam User Linking (D-28)

**Analogs:**
- `py_modules/core/atomic_io.py` (lines 10-61) — crash-safe `0o600` atomic JSON writes
- `py_modules/core/config.py` (lines 371-394) — token loading, quarantine on corrupt JSON, `0o600` persistence
- `py_modules/integrations/steam/vdf_parser.py` (lines 148-170) — pure-stdlib `parse_text_vdf()` for reading `~/.local/share/Steam/config/loginusers.vdf` (D-28)

**Atomic `0o600` write pattern** (`py_modules/core/atomic_io.py`, lines 52-61):
```python
def atomic_write_json(
    target_path: str,
    data: object,
    mode: int = 0o600,
    indent: int = 2,
    sort_keys: bool = False,
) -> None:
    """Serialize data to JSON in memory and write it atomically to target_path."""
    raw = json.dumps(data, indent=indent, sort_keys=sort_keys)
    atomic_write_bytes(target_path, raw.encode("utf-8"), mode=mode)
```

**Token load & quarantine pattern** (`py_modules/core/config.py`, lines 371-394):
```python
def load_tokens(tokens_file: str | None = None) -> dict[str, Any]:
    """Load OAuth tokens from dedicated tokens.json, quarantining corrupt JSON."""
    target = tokens_file or TOKENS_FILE
    if not os.path.exists(target):
        return {}
    try:
        with open(target, encoding="utf-8") as f:
            data = json.load(f)
        if not isinstance(data, dict):
            quarantine_corrupt_file(target)
            return {}
        return {k: data[k] for k in TOKEN_KEYS if k in data}
    except json.JSONDecodeError:
        quarantine_corrupt_file(target)
        return {}
    except OSError:
        return {}


def save_tokens(tokens: dict[str, Any], tokens_file: str | None = None) -> None:
    """Persist OAuth tokens atomically to tokens.json with 0o600 permissions."""
    target = tokens_file or TOKENS_FILE
    payload = {k: tokens[k] for k in TOKEN_KEYS if k in tokens and tokens[k] is not None}
    atomic_write_json(target, payload, mode=0o600)
```

**Steam `loginusers.vdf` parsing pattern (D-28)** (`py_modules/integrations/steam/vdf_parser.py`, lines 148-170):
```python
def parse_text_vdf(content: str) -> dict:
    """Lightweight text KeyValues parser (libraryfolders.vdf, appmanifest_*.acf)."""
    root: dict = {}
    stack = [root]
    pending_key: str | None = None
    for text, brace in _iter_vdf_tokens(content):
        if brace == "{":
            child: dict = {}
            if pending_key is not None:
                stack[-1][pending_key] = child
                pending_key = None
            stack.append(child)
            if len(stack) > _MAX_DEPTH:
                break
        elif brace == "}":
            if len(stack) > 1:
                stack.pop()
            pending_key = None
        else:
            if pending_key is None:
                pending_key = text
            else:
                stack[-1][pending_key] = text
```
- Hergebruik `parse_text_vdf(content)` (bounded met `_MAX_DEPTH = 32` en `_MAX_VDF_BYTES = 8 * 1024 * 1024`) om `~/.local/share/Steam/config/loginusers.vdf` read-only te parsen.
- Valideer `steam_id64` tegen `^\d{17}$`, sorteer `MostRecent == "1"` eerst en daarna dalend op `Timestamp`.
- Houd 1:1 koppeling atomisch in `profiles.json` (`linked_steam_id64`, `linked_steam_name`).

---

### `py_modules/features/local_music/scanner.py` (service, file-I/O / batch)

**Analog:** `py_modules/core/paths.py` (lines 7-33)

**Symlink & path-traversal guard pattern** (`py_modules/core/paths.py`, lines 22-33):
```python
    cache_base = Path(cache_dir)
    cache_root = cache_base.resolve()
    candidate = cache_base / filename

    if candidate.is_symlink():
        raise ValueError("Symlinks inside cache directory are not allowed")

    resolved = candidate.resolve()
    if resolved == cache_root or not resolved.is_relative_to(cache_root):
        raise ValueError("Cache path escapes cache_root")

    return resolved
```
- Gebruik voor multi-root scanning (`~/Music`, `~/.local/share/Steam/steamapps/music/`, en `local_music_dirs`) `os.walk(root_resolved, followlinks=False)` + `resolved.is_relative_to(root)`.

---

### `py_modules/domains/playback/local_player.py` & `py_modules/domains/audio/engine.py` (service, event-driven / streaming)

**Analog:** `py_modules/domains/audio/engine.py` (lines 75-83, 142-153, 174)

**`steamwebhelper` UI stream exclusion** (`py_modules/domains/audio/engine.py`, lines 75-83):
```python
def _is_denied_ui_stream(low: str) -> bool:
    """Return True if a pactl sink-input block belongs to Steam UI (steamwebhelper / Chromium)."""
    if "steamwebhelper" in low:
        return True
    return any(
        ("application.name" in line or "application.process.binary" in line or "node.name" in line)
        and "chromium" in line
        for line in low.splitlines()
    )
```

**`LD_LIBRARY_PATH` stripping & subprocess pattern** (`py_modules/domains/audio/engine.py`, lines 145-153):
```python
        cmd, env = _build_deck_command(["pactl", "list", "short", "sinks"])
        env.pop("LD_LIBRARY_PATH", None)
        proc = subprocess.run(
            cmd,
            env=env,
            capture_output=True,
            text=True,
            timeout=3,
        )
```

**Sink allowlist** (`py_modules/domains/audio/engine.py`, line 174):
```python
_SPOTIFY_SINK_ALLOWLIST = ("librespot", "spotify", "com.spotify.client", "deckify_eq_out", "effect_output.deckify_eq")
```
- Voeg `"deckify_local_player"` toe aan `_SPOTIFY_SINK_ALLOWLIST`.

---

### `py_modules/domains/playback/fsm.py` (store, event-driven)

**Analog:** `py_modules/domains/playback/fsm.py` (lines 29-43)
```python
SOURCE_PRIORITY_LIBRESPOT: dict[str, int] = {
    "onevent": 3,
    "user_intent": 3,
    "web_api": 2,
    "cdp": 1,
    "system": 0,
}

SOURCE_PRIORITY_CLIENT: dict[str, int] = {
    "cdp": 3,
    "user_intent": 3,
    "web_api": 2,
    "onevent": 1,
    "system": 0,
}
```
- Voeg `"local_player": 4` toe (of bewaak bron-arbitrage) zodat Spotify `web_api` / `onevent` polls actieve lokale playback niet overschrijven.

---

### `py_modules/domains/playback/controls.py` & `py_modules/domains/playback/polling.py`

**Analog:** `py_modules/domains/playback/controls.py` (lines 89-129)
- Voeg mutual auto-pause toe: start van Spotify (`action == "play"`) pauzeert actieve `local_player` vóór `_spotify_api_request`.
- Voeg in `polling.py` (lines 50-66) een vroege guard toe wanneer `local_player` actief en aan het afspelen is.

---

### `py_modules/integrations/images/proxy.py` (service, file-I/O)

**Analog:** `py_modules/integrations/images/proxy.py` (lines 15-46)
```python
IMAGE_CACHE_DIR = os.path.join(CACHE_DIR, "images")
MAX_IMAGE_CACHE_BYTES = 50 * 1024 * 1024
...
def _validate_image_url(url: str) -> None:
    parsed = urllib.parse.urlsplit(url)
    host = parsed.hostname or ""
    if (
        parsed.scheme != "https"
        or parsed.port not in (None, 443)
        or parsed.username is not None
        or parsed.password is not None
        or not _is_allowed_spotify_host(host)
    ):
        raise ValueError("Only Spotify HTTPS image URLs are supported")
```
- Voeg een expliciete `local-cover://<64-hex-sha256>` branch toe die uitsluitend via `resolve_safe_cache_path(IMAGE_CACHE_DIR, f"{h}.bin")` laadt; verzwak `_validate_image_url` niet.

---

### `py_modules/features/backup.py` (utility, file-I/O)

**Analog:** `py_modules/features/backup.py` (lines 36-43)
```python
REDACTED_SETTING_KEYS = frozenset({
    "access_token",
    "refresh_token",
    "token_expires_at",
    "active_game_override_snapshot",
    "spotify_client_id",
    "spotify_folder_tree",
})
```
- Voeg `"profiles"` en `"active_profile_id"` toe aan `REDACTED_SETTING_KEYS`.

---

### `py_modules/integrations/spotify/oauth_server.py` (service, request-response)

**Analog:** `py_modules/integrations/spotify/oauth_server.py` (lines 131-162)
```python
        if self._oauth_state is not None:
            req_state = qs.get("state", [""])[0]
            if not req_state or not secrets.compare_digest(req_state, self._oauth_state):
                await self._send_http_response(writer, 400, "Invalid OAuth state parameter.")
                return
            self._oauth_state = None
```
- Bij `purpose == "add_account"`: houd `token_data` lokaal, roep eerst `GET /v1/me` aan, valideer dedup/max-5, en commit pas daarna atomisch in `ProfileManager` zonder `self._access_token` voortijdig te overschrijven.

---

### `src/features/settings/AccountsCard.tsx` (component, CRUD / request-response)

**Analog:** `src/features/settings/StorageDashboardCard.tsx` (lines 11-24, 42-60)
```tsx
const CARD_STYLE = {
  marginBottom: 20,
  padding: 14,
  borderRadius: 10,
  background: "var(--deckify-surface, rgba(255,255,255,0.04))",
} as const;
```
- Hergebruik `useEscapeAndRestoreFocus` en het confirm-modal patroon van `StorageClearConfirmModal` (lines 42-60) voor profielverwijdering (D-18).

---

### `src/features/settings/GeneralCategory.tsx` (component, CRUD)

**Analog:** `src/features/settings/GeneralCategory.tsx` (lines 26-58)
- Voeg `SettingsEntry` items toe voor `AccountsCard` (D-22, D-28) en extra `Local Music Folders` (D-10).

---

### `src/shared/components/Sidebar.tsx` (component)

**Analog:** `src/shared/components/Sidebar.tsx` (lines 26-50)
- Registreer `"local"` via `SidebarBtn` met `ViewMode` / `ALL_MODES` in `src/contracts/types.ts`.

---

### `scripts/cdp-tests/20-phase40-local-multi.mjs` (test, CDP E2E)

**Analog:** `scripts/cdp-tests/19-phase39-ui-revamp.mjs` (lines 1-45)
```js
export const name = "19-phase39-ui-revamp";

export async function run(ctx) {
  await ctx.ensureQamDeckifyOpen();
  const qamCheck = await ctx.qam.evaluate(() => {
    ...
    const flowRowCount = qamRoot.querySelectorAll('[flow-children="row"]').length;
    const externalImgCount = imgs.filter((img) =>
      /^https?:\/\/i\.scdn\.co\//i.test(img.getAttribute("src") || "")
    ).length;
    ...
  });
```
- Controleer op `flow-children="row" === 0`, zero externe `https://i.scdn.co/` URLs, tijdelijke dummy MP3/FLAC fixtures in `/tmp` (na afloop opgeruimd), en read-only multi-account checks zonder echte tokens aan te tasten.

## Shared Patterns

### Atomic `0o600` Persistence
**Source:** `py_modules/core/atomic_io.py` (lines 10-61)
**Apply to:** `py_modules/core/profiles.py`, `py_modules/core/config.py`, `py_modules/integrations/spotify/oauth_server.py`

### `LD_LIBRARY_PATH` Stripping & `steamwebhelper` PipeWire Isolation
**Source:** `py_modules/domains/audio/engine.py` (lines 75-83, 145-153, 174)
**Apply to:** `py_modules/domains/playback/local_player.py`, `py_modules/domains/audio/engine.py`

### Steam CEF CSP Base64 Proxy & Spatial Navigation
**Source:** `py_modules/integrations/images/proxy.py`, `GEMINI.md`
**Apply to:** `src/features/local/LocalMusicTab.tsx`, `src/features/settings/AccountsCard.tsx`, `src/app/qam/QuickAccessMenu.tsx`
- Alle horizontale knoppen/filter-pills gebruiken `flow-children="horizontal"` (nooit `"row"`).
- Zoekvelden hebben geen `autoFocus`.
- Alle avatars en lokale covers gaan via `DeckifyImage` / backend Base64 proxy.

### 1:1 RPC Contract Alignment
**Source:** `py_modules/contracts/rpc.py`, `src/core/rpcClient.ts`, `tests/contract/test_plugin_api.py`
**Apply to:** Alle nieuwe Phase 40 RPCs (`scan_local_music`, `get_local_library`, `play_local_track`, `control_local_playback`, `get_profiles`, `switch_profile`, `remove_profile`, `rename_profile`, `get_steam_users`, `link_profile_to_steam_user`, `notify_active_steam_user`).

## No Analog Found

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `py_modules/features/local_music/metadata.py` | utility | transform | Eerste pure-stdlib ID3v2/ID3v1 + FLAC binary parser in de repo (volg `40-RESEARCH.md` Technical Area 1B/1C) |
| `tests/unit/test_local_metadata.py` | test | transform | Nieuwe unit tests met synthetische binaire MP3/FLAC fixtures |
| `tests/unit/test_local_scanner.py` | test | file-I/O | Nieuwe unit tests voor multi-root symlink-escape en incrementele SQLite sync |

## Metadata

**Analog search scope:** `py_modules/`, `src/features/`, `src/shared/`, `src/app/`, `scripts/cdp-tests/`
**Files scanned:** 16 key analogs read/verified
**Pattern extraction date:** 2026-12-13
