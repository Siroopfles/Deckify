"""Pure-stdlib Steam VDF parsing and installed-game discovery (Phase 07).

Parses Valve binary KeyValues (shortcuts.vdf), text KeyValues
(libraryfolders.vdf / appmanifest_*.acf) and computes unsigned 32-bit AppIDs
for Non-Steam shortcuts matching SteamClient.Apps `unAppID`.
"""
import base64
import contextlib
import glob
import os
import re
import stat
import struct
import threading
import time
import zlib

from py_modules.core.config import DECK_HOME, MAX_IMAGE_BYTES, decky

_TYPE_DICT = 0
_TYPE_STRING = 1
_TYPE_INT32 = 2
_TYPE_FLOAT32 = 3
_TYPE_PTR = 4
_TYPE_WSTRING = 5
_TYPE_COLOR = 6
_TYPE_UINT64 = 7
_TYPE_INT64 = 10
_TYPE_END = 8

_MAX_DEPTH = 32
_MAX_VDF_BYTES = 8 * 1024 * 1024
_CACHE_TTL = 30.0
_games_cache_lock = threading.Lock()
_games_cache: dict = {"ts": 0.0, "games": None, "shortcuts_mtimes": {}}


def _read_cstring(data: bytes, pos: int) -> tuple[str, int]:
    end = data.index(b"\x00", pos)  # ValueError if unterminated
    return data[pos:end].decode("utf-8", errors="replace"), end + 1


def _read_wstring(data: bytes, pos: int) -> tuple[str, int]:
    """Read a null-terminated UTF-16LE string from binary VDF."""
    cur = pos
    length = len(data)
    while cur + 1 < length:
        if data[cur] == 0 and data[cur + 1] == 0:
            return data[pos:cur].decode("utf-16-le", errors="replace"), cur + 2
        cur += 2
    raise ValueError("Unterminated UTF-16LE string in binary VDF")


def _lookup_ci(mapping: dict, target: str, default=None):
    """Case-insensitive dict key lookup."""
    if not isinstance(mapping, dict):
        return default
    if target in mapping:
        return mapping[target]
    low = target.lower()
    for k, v in mapping.items():
        if isinstance(k, str) and k.lower() == low:
            return v
    return default


def parse_binary_vdf(data: bytes) -> dict:
    """Parse Valve binary KeyValues into a dict. Returns partial result on corrupt input."""
    root: dict = {}
    stack = [root]
    pos = 0
    length = len(data)
    try:
        while pos < length:
            type_byte = data[pos]
            pos += 1
            if type_byte == _TYPE_END:
                if len(stack) == 1:
                    break
                stack.pop()
                continue
            key, pos = _read_cstring(data, pos)
            current = stack[-1]
            if type_byte == _TYPE_DICT:
                if len(stack) >= _MAX_DEPTH:
                    break
                child: dict = {}
                current[key] = child
                stack.append(child)
            elif type_byte == _TYPE_STRING:
                current[key], pos = _read_cstring(data, pos)
            elif type_byte == _TYPE_INT32:
                current[key] = struct.unpack_from("<i", data, pos)[0]
                pos += 4
            elif type_byte == _TYPE_FLOAT32:
                current[key] = struct.unpack_from("<f", data, pos)[0]
                pos += 4
            elif type_byte in (_TYPE_PTR, _TYPE_COLOR):
                current[key] = struct.unpack_from("<I", data, pos)[0]
                pos += 4
            elif type_byte == _TYPE_WSTRING:
                current[key], pos = _read_wstring(data, pos)
            elif type_byte == _TYPE_UINT64:
                current[key] = struct.unpack_from("<Q", data, pos)[0]
                pos += 8
            elif type_byte == _TYPE_INT64:
                current[key] = struct.unpack_from("<q", data, pos)[0]
                pos += 8
            else:
                break  # unknown type: stop, keep partial result
    except (struct.error, IndexError, ValueError):
        pass
    return root


def normalize_appid(raw_appid) -> int | None:
    """Normalize a signed or unsigned 32-bit AppID into unsigned 32-bit range."""
    if isinstance(raw_appid, bool) or raw_appid is None:
        return None
    try:
        return int(raw_appid) & 0xFFFFFFFF
    except (TypeError, ValueError, OverflowError):
        return None


def compute_non_steam_appid(exe: str, app_name: str, raw_appid: int | None = None) -> int:
    """Return the unsigned 32-bit AppID for a Non-Steam shortcut."""
    if raw_appid:
        # shortcuts.vdf stores appid as signed int32; repack as unsigned to avoid sign inversion
        normalized = normalize_appid(raw_appid)
        if normalized is not None:
            return normalized
    crc = zlib.crc32(f"{exe}{app_name}".encode()) & 0xFFFFFFFF
    return (crc | 0x80000000) & 0xFFFFFFFF


def normalize_game_token(value: str | None) -> str:
    """Normalize a game title or executable token for fuzzy fallback matching."""
    if not isinstance(value, str):
        return ""
    cleaned = value.strip().strip('"').strip("'")
    return re.sub(r"[^a-z0-9]+", "", cleaned.lower())


def _normalize_exe_basename(exe: str | None) -> str:
    if not isinstance(exe, str):
        return ""
    cleaned = exe.strip().strip('"').strip("'").replace("\\", "/")
    base = os.path.basename(cleaned)
    stem, ext = os.path.splitext(base)
    if ext.lower() in (".exe", ".sh", ".appimage", ".bin", ".bat", ".cmd"):
        base = stem
    return normalize_game_token(base)


def _iter_vdf_tokens(content: str):
    """Yield (quoted_string, brace) tokens from text VDF in linear O(n) time.

    Skips // line comments outside quotes and decodes basic escape sequences.
    """
    n = len(content)
    i = 0
    _escapes = {"n": "\n", "t": "\t", "r": "\r", "\\": "\\", '"': '"'}
    while i < n:
        ch = content[i]
        if ch == "/" and i + 1 < n and content[i + 1] == "/":
            nl = content.find("\n", i + 2)
            i = n if nl == -1 else nl + 1
        elif ch == "{" or ch == "}":
            yield None, ch
            i += 1
        elif ch == '"':
            i += 1
            chars: list[str] = []
            while i < n:
                c = content[i]
                if c == "\\":
                    if i + 1 < n:
                        nxt = content[i + 1]
                        chars.append(_escapes.get(nxt, nxt))
                        i += 2
                    else:
                        i += 1
                elif c == '"':
                    i += 1
                    yield "".join(chars), None
                    break
                else:
                    chars.append(c)
                    i += 1
        else:
            i += 1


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
                pending_key = None
    return root


def _steam_roots() -> list[str]:
    return [
        os.path.join(DECK_HOME, ".local", "share", "Steam"),
        os.path.join(DECK_HOME, ".steam", "steam"),
    ]


def _read_text(path: str) -> str:
    """Bounded, symlink-refusing text read for VDF/appmanifest files (INT-22)."""
    data = _read_bounded_vdf(path)
    if data is None:
        return ""
    return data.decode("utf-8", errors="replace")


def parse_libraryfolders_vdf(content: str) -> list[str]:
    """Return list of library folder paths from libraryfolders.vdf text."""
    parsed = parse_text_vdf(content)
    folders = _lookup_ci(parsed, "libraryfolders") or parsed
    paths: list[str] = []
    if isinstance(folders, dict):
        for value in folders.values():
            if isinstance(value, dict):
                p = _lookup_ci(value, "path")
                if p:
                    paths.append(p)
            elif isinstance(value, str) and value and os.sep in value:
                paths.append(value)
    return paths


def parse_appmanifest(content: str) -> dict | None:
    state = _lookup_ci(parse_text_vdf(content), "AppState")
    if not isinstance(state, dict):
        return None
    try:
        app_id = int(_lookup_ci(state, "appid", 0))
    except (TypeError, ValueError):
        return None
    name = _lookup_ci(state, "name")
    if app_id <= 0 or not isinstance(name, str) or not name:
        return None
    return {"app_id": app_id, "name": name, "installdir": _lookup_ci(state, "installdir", "")}


def _scan_steam_games() -> list[dict]:
    games: dict[int, dict] = {}
    for root in _steam_roots():
        lib_paths = [root]
        lf = _read_text(os.path.join(root, "steamapps", "libraryfolders.vdf"))
        if lf:
            lib_paths.extend(parse_libraryfolders_vdf(lf))
        for lib in dict.fromkeys(lib_paths):
            for manifest in glob.glob(os.path.join(lib, "steamapps", "appmanifest_*.acf")):
                info = parse_appmanifest(_read_text(manifest))
                if info and info["app_id"] not in games:
                    games[info["app_id"]] = {
                        "app_id": info["app_id"],
                        "name": info["name"],
                        "is_steam": True,
                        "is_non_steam": False,
                        "icon_url": f"https://cdn.cloudflare.steamstatic.com/steam/apps/{info['app_id']}/library_600x900.jpg",
                    }
    return list(games.values())


_GRID_EXTENSIONS_MIME = (
    (".png", "image/png"),
    (".jpg", "image/jpeg"),
    (".jpeg", "image/jpeg"),
    (".webp", "image/webp"),
)


_ICON_ALLOWED_ROOTS = (DECK_HOME, "/run/media/deck")
_SYSTEM_PATH_PREFIXES = ("/etc", "/root", "/proc", "/sys", "/var", "/usr")


def _icon_path_allowed(file_path: str, extra_roots: tuple[str, ...] = ()) -> bool:
    """Canonical containment for icon reads (INT-22).

    Icons may live in the deck home or on a mounted SD card (plus the
    Steam config dir the caller already resolved); system trees are never
    readable through a crafted shortcuts.vdf icon_path, and a symlinked
    parent directory cannot escape the allowed roots.
    """
    try:
        real = os.path.realpath(file_path)
    except (OSError, ValueError):
        return False
    if any(real == prefix or real.startswith(prefix + os.sep) for prefix in _SYSTEM_PATH_PREFIXES):
        return False
    for root in (*extra_roots, *_ICON_ALLOWED_ROOTS):
        if not root:
            continue
        real_root = os.path.realpath(root)
        if real == real_root or real.startswith(real_root + os.sep):
            return True
    return False


def _read_image_data_uri(file_path: str, extra_roots: tuple[str, ...] = ()) -> str:
    if (
        not file_path
        or os.path.islink(file_path)
        or not os.path.isfile(file_path)
        or not _icon_path_allowed(file_path, extra_roots)
    ):
        return ""
    lower_path = file_path.lower()
    mime = next((m for ext, m in _GRID_EXTENSIONS_MIME if lower_path.endswith(ext)), "")
    if not mime:
        return ""
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(file_path, flags)
    except OSError:
        return ""
    try:
        st = os.fstat(fd)
        if st.st_size > MAX_IMAGE_BYTES:
            return ""
        with os.fdopen(fd, "rb") as f:
            fd = -1
            raw = f.read(MAX_IMAGE_BYTES + 1)
    except OSError:
        return ""
    finally:
        if fd >= 0:
            with contextlib.suppress(OSError):
                os.close(fd)
    if not raw or len(raw) > MAX_IMAGE_BYTES:
        return ""
    return f"data:{mime};base64,{base64.b64encode(raw).decode('ascii')}"


def _resolve_non_steam_grid_cover(config_dir: str, app_id: int, icon_path: str = "") -> str:
    grid_dir = os.path.join(config_dir, "grid")
    if os.path.isdir(grid_dir):
        for suffix in (f"{app_id}p", str(app_id)):
            for ext, _ in _GRID_EXTENSIONS_MIME:
                uri = _read_image_data_uri(
                    os.path.join(grid_dir, f"{suffix}{ext}"), extra_roots=(config_dir,)
                )
                if uri:
                    return uri
    if icon_path:
        uri = _read_image_data_uri(icon_path, extra_roots=(config_dir,))
        if uri:
            return uri
    return ""


def _shortcuts_paths() -> list[str]:
    paths: list[str] = []
    for root in _steam_roots():
        for path in glob.glob(os.path.join(root, "userdata", "*", "config", "shortcuts.vdf")):
            if not os.path.islink(path):
                paths.append(path)
    return sorted(set(paths))


def _collect_shortcuts_mtimes() -> dict[str, int]:
    mtimes: dict[str, int] = {}
    for path in _shortcuts_paths():
        try:
            st = os.lstat(path)
            mtimes[path] = int(getattr(st, "st_mtime_ns", int(st.st_mtime * 1_000_000_000)))
        except OSError:
            continue
    return mtimes


def _read_bounded_vdf(path: str) -> bytes | None:
    if os.path.islink(path):
        return None
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    try:
        fd = os.open(path, flags)
    except OSError:
        return None
    try:
        st = os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_size > _MAX_VDF_BYTES:
            return None
        with os.fdopen(fd, "rb") as f:
            fd = -1
            data = f.read(_MAX_VDF_BYTES + 1)
    except OSError:
        return None
    finally:
        if fd >= 0:
            with contextlib.suppress(OSError):
                os.close(fd)
    if len(data) > _MAX_VDF_BYTES:
        return None
    return data


def _scan_non_steam_games(shortcuts_paths: list[str] | None = None) -> list[dict]:
    games: dict[int, dict] = {}
    for path in (shortcuts_paths if shortcuts_paths is not None else _shortcuts_paths()):
        data = _read_bounded_vdf(path)
        if data is None:
            continue
        config_dir = os.path.dirname(path)
        try:
            parsed = parse_binary_vdf(data)
        except (struct.error, OSError):
            continue
        shortcuts = _lookup_ci(parsed, "shortcuts") or {}
        if not isinstance(shortcuts, dict):
            continue
        for entry in shortcuts.values():
            if not isinstance(entry, dict):
                continue
            lower = {str(k).lower(): v for k, v in entry.items()}
            name = lower.get("appname")
            if not isinstance(name, str) or not name.strip():
                continue
            raw_exe = lower.get("exe", "")
            exe = raw_exe if isinstance(raw_exe, str) else ""
            raw_icon = lower.get("icon", "")
            icon_path = raw_icon if isinstance(raw_icon, str) else ""
            raw = lower.get("appid")
            app_id = compute_non_steam_appid(exe, name, raw if isinstance(raw, int) else None)
            games.setdefault(app_id, {
                "app_id": app_id,
                "name": name,
                "exe": exe,
                "is_steam": False,
                "is_non_steam": True,
                "icon_url": _resolve_non_steam_grid_cover(config_dir, app_id, icon_path),
            })
    return list(games.values())


def get_installed_games(force_refresh: bool = False) -> list[dict]:
    """Aggregate Steam + Non-Steam games, cached for 30s or until shortcuts.vdf mtime changes."""
    now = time.monotonic()
    shortcut_paths = _shortcuts_paths()
    current_mtimes: dict[str, int] = {}
    for path in shortcut_paths:
        try:
            st = os.lstat(path)
            current_mtimes[path] = int(getattr(st, "st_mtime_ns", int(st.st_mtime * 1_000_000_000)))
        except OSError:
            continue
    with _games_cache_lock:
        cached = _games_cache["games"]
        mtimes_changed = current_mtimes != _games_cache.get("shortcuts_mtimes")
        if (
            not force_refresh
            and not mtimes_changed
            and cached is not None
            and (now - _games_cache["ts"]) < _CACHE_TTL
        ):
            return list(cached)
    try:
        games = _scan_steam_games() + _scan_non_steam_games(shortcuts_paths=shortcut_paths)
    except Exception as e:
        decky.logger.error("get_installed_games failed: %s", e)
        games = []
    games.sort(key=lambda g: str(g.get("name") or "").lower())
    with _games_cache_lock:
        _games_cache["games"] = games
        _games_cache["ts"] = now
        _games_cache["shortcuts_mtimes"] = current_mtimes
        return list(games)


def match_non_steam_game(
    app_id: int | None,
    title: str | None = None,
    exe: str | None = None,
    games: list[dict] | None = None,
) -> dict | None:
    """Match a Non-Steam game by unsigned 32-bit AppID, falling back to normalized title/exe."""
    game_list = games if games is not None else get_installed_games()
    target_appid = normalize_appid(app_id)
    if target_appid is not None:
        for game in game_list:
            if normalize_appid(game.get("app_id")) == target_appid:
                return game

    target_title = normalize_game_token(title)
    if target_title:
        for game in game_list:
            if not game.get("is_non_steam"):
                continue
            if normalize_game_token(game.get("name")) == target_title:
                return game

    target_exe = _normalize_exe_basename(exe)
    if target_exe:
        for game in game_list:
            if not game.get("is_non_steam"):
                continue
            if _normalize_exe_basename(game.get("exe")) == target_exe:
                return game
            if normalize_game_token(game.get("name")) == target_exe:
                return game
    return None
