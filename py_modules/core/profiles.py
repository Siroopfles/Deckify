"""Multi-account Spotify profile registry, legacy token migration, and Steam user linking (MULTI-01)."""

from __future__ import annotations

import contextlib
import copy
import json
import os
import re
import shutil
import time
import uuid
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from py_modules.core.atomic_io import atomic_write_json, quarantine_corrupt_file
from py_modules.core.config import DECK_HOME, TOKEN_KEYS
from py_modules.core.decky_shim import decky
from py_modules.integrations.steam.vdf_parser import parse_text_vdf

MAX_PROFILES = 5
PROFILE_SCHEMA_VERSION = 1
DEFAULT_PROFILE_ID = "default"
MAX_NICKNAME_LENGTH = 64
MAX_LOGINUSERS_BYTES = 8 * 1024 * 1024

_PROFILE_ID_RE = re.compile(r"^[A-Za-z0-9_-]{1,64}$")
_STEAM_ID64_RE = re.compile(r"^\d{17}$")
_SAFE_SLUG_RE = re.compile(r"[^A-Za-z0-9_-]+")

_DEFAULT_LOGINUSERS_PATH = os.path.join(DECK_HOME, ".local", "share", "Steam", "config", "loginusers.vdf")

_MIGRATED_SHARED_SETTING_KEYS = (
    "spotify_client_id",
    "scopes_version",
    "pinned_playlists",
    "search_history",
    "playlist_folders",
)


def sanitize_profile_id(raw: str) -> str:
    """Strictly validate profile_id against ^[A-Za-z0-9_-]{1,64}$, rejecting traversal or invalid chars."""
    if not isinstance(raw, str):
        raise ValueError("profile_id must be a string")
    if not _PROFILE_ID_RE.fullmatch(raw):
        raise ValueError(f"Invalid profile_id: {raw!r}")
    return raw


def _utc_now_iso() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _profile_label(profile: dict[str, Any]) -> str:
    nickname = str(profile.get("nickname") or "").strip()
    if nickname:
        return nickname
    display_name = str(profile.get("display_name") or "").strip()
    if display_name:
        return display_name
    user_id = str(profile.get("spotify_user_id") or "").strip()
    if user_id:
        return user_id
    return str(profile.get("profile_id") or DEFAULT_PROFILE_ID)


def _dir_size_bytes(path: str) -> int:
    total = 0
    if not os.path.isdir(path):
        return 0
    try:
        for root, _, files in os.walk(path, followlinks=False):
            for fname in files:
                fpath = os.path.join(root, fname)
                try:
                    if not os.path.islink(fpath) and os.path.isfile(fpath):
                        total += os.path.getsize(fpath)
                except OSError:
                    continue
    except OSError:
        pass
    return total


def _make_empty_profile_entry(
    profile_id: str,
    *,
    spotify_user_id: str | None = None,
    display_name: str = "",
    nickname: str = "",
    avatar_url: str = "",
    spotify_client_id: str = "",
    scopes_version: int = 0,
    added_at: str | None = None,
    last_used_at: float | None = None,
    linked_steam_id64: str | None = None,
    linked_steam_name: str | None = None,
    liked_cache: dict[str, Any] | None = None,
    recently_played: list[Any] | None = None,
    pinned_playlists: list[Any] | None = None,
    search_history: list[Any] | None = None,
    playlist_folders: list[Any] | None = None,
) -> dict[str, Any]:
    return {
        "profile_id": sanitize_profile_id(profile_id),
        "spotify_user_id": str(spotify_user_id).strip() if spotify_user_id else None,
        "display_name": str(display_name or "").strip(),
        "nickname": str(nickname or "").strip()[:MAX_NICKNAME_LENGTH],
        "avatar_url": str(avatar_url or "").strip(),
        "spotify_client_id": str(spotify_client_id or "").strip(),
        "scopes_version": int(scopes_version or 0) if not isinstance(scopes_version, bool) else 0,
        "added_at": added_at or _utc_now_iso(),
        "last_used_at": float(last_used_at if last_used_at is not None else time.time()),
        "linked_steam_id64": (
            linked_steam_id64
            if isinstance(linked_steam_id64, str) and _STEAM_ID64_RE.fullmatch(linked_steam_id64)
            else None
        ),
        "linked_steam_name": str(linked_steam_name).strip() if linked_steam_name else None,
        "liked_cache": copy.deepcopy(liked_cache) if isinstance(liked_cache, dict) else {},
        "recently_played": copy.deepcopy(recently_played) if isinstance(recently_played, list) else [],
        "pinned_playlists": copy.deepcopy(pinned_playlists) if isinstance(pinned_playlists, list) else [],
        "search_history": copy.deepcopy(search_history) if isinstance(search_history, list) else [],
        "playlist_folders": copy.deepcopy(playlist_folders) if isinstance(playlist_folders, list) else [],
    }


def _extract_token_payload(tokens: dict[str, Any] | None) -> dict[str, Any]:
    if not isinstance(tokens, dict):
        return {}
    return {k: tokens[k] for k in TOKEN_KEYS if k in tokens and tokens[k] is not None}


def _has_usable_tokens(tokens: dict[str, Any] | None) -> bool:
    if not isinstance(tokens, dict):
        return False
    return bool(str(tokens.get("access_token") or "").strip() or str(tokens.get("refresh_token") or "").strip())


def discover_steam_users(loginusers_path: str | None = None) -> list[dict[str, Any]]:
    """Read Steam loginusers.vdf read-only and return discovered accounts sorted by recency (D-28)."""
    target = loginusers_path or _DEFAULT_LOGINUSERS_PATH
    if not target or os.path.islink(target) or not os.path.isfile(target):
        return []
    flags = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0)
    fd = -1
    try:
        fd = os.open(target, flags)
        st = os.fstat(fd)
        if st.st_size <= 0 or st.st_size > MAX_LOGINUSERS_BYTES:
            return []
        with os.fdopen(fd, "r", encoding="utf-8", errors="replace") as f:
            fd = -1
            content = f.read(MAX_LOGINUSERS_BYTES + 1)
    except OSError:
        return []
    finally:
        if fd >= 0:
            with contextlib.suppress(OSError):
                os.close(fd)

    if not content or len(content.encode("utf-8", errors="replace")) > MAX_LOGINUSERS_BYTES:
        return []

    try:
        parsed = parse_text_vdf(content)
    except Exception:
        return []

    if not isinstance(parsed, dict):
        return []

    users_section = parsed.get("users")
    if not isinstance(users_section, dict):
        users_section = parsed.get("Users")
    if not isinstance(users_section, dict):
        return []

    discovered: list[dict[str, Any]] = []
    for raw_id, raw_entry in users_section.items():
        if not isinstance(raw_id, str) or not _STEAM_ID64_RE.fullmatch(raw_id.strip()):
            continue
        if not isinstance(raw_entry, dict):
            continue
        steam_id64 = raw_id.strip()
        persona_name = str(raw_entry.get("PersonaName") or raw_entry.get("personaname") or "").strip()
        account_name = str(raw_entry.get("AccountName") or raw_entry.get("accountname") or "").strip()
        display_name = persona_name or account_name or steam_id64
        most_recent_raw = str(raw_entry.get("MostRecent") or raw_entry.get("mostrecent") or "0").strip()
        most_recent = most_recent_raw == "1"
        ts_raw = raw_entry.get("Timestamp") or raw_entry.get("timestamp") or 0
        try:
            timestamp = int(ts_raw)
        except (TypeError, ValueError):
            timestamp = 0
        discovered.append(
            {
                "steam_id64": steam_id64,
                "persona_name": persona_name,
                "account_name": account_name,
                "display_name": display_name,
                "most_recent": most_recent,
                "timestamp": timestamp,
            }
        )

    discovered.sort(key=lambda u: (1 if u["most_recent"] else 0, u["timestamp"]), reverse=True)
    return discovered


class ProfileManager:
    """Manages isolated multi-account Spotify profiles, 0o600 token files, and Steam user linking."""

    def __init__(self, settings_dir: str) -> None:
        self._settings_dir = os.path.abspath(settings_dir)
        self._profiles_file = os.path.join(self._settings_dir, "profiles.json")
        self._profiles_dir = os.path.join(self._settings_dir, "profiles")
        self._legacy_tokens_file = os.path.join(self._settings_dir, "tokens.json")
        self._schema_version = PROFILE_SCHEMA_VERSION
        self._active_profile_id: str | None = None
        self._profiles: dict[str, dict[str, Any]] = {}

    @property
    def settings_dir(self) -> str:
        return self._settings_dir

    @property
    def profiles_file(self) -> str:
        return self._profiles_file

    @property
    def profiles_dir(self) -> str:
        return self._profiles_dir

    def _profile_dir(self, profile_id: str) -> Path:
        pid = sanitize_profile_id(profile_id)
        root = Path(self._profiles_dir).resolve()
        candidate = (root / pid).resolve()
        root_prefix = str(root).rstrip(os.sep) + os.sep
        if candidate == root or not str(candidate).startswith(root_prefix):
            raise ValueError(f"profile_id path escapes profiles_dir: {profile_id!r}")
        return candidate

    def _tokens_path(self, profile_id: str) -> str:
        return str(self._profile_dir(profile_id) / "tokens.json")

    def _save_registry(self) -> None:
        payload = {
            "schema_version": self._schema_version,
            "active_profile_id": self._active_profile_id,
            "profiles": self._profiles,
        }
        atomic_write_json(self._profiles_file, payload, mode=0o600)

    def _generate_profile_id(self, spotify_user_id: str | None = None) -> str:
        if spotify_user_id:
            slug = _SAFE_SLUG_RE.sub("_", spotify_user_id.strip()).strip("_")[:48]
            if slug and _PROFILE_ID_RE.fullmatch(slug) and slug not in self._profiles:
                return slug
            if slug:
                for idx in range(2, 100):
                    candidate = f"{slug}_{idx}"[:64]
                    if _PROFILE_ID_RE.fullmatch(candidate) and candidate not in self._profiles:
                        return candidate
        for _ in range(16):
            candidate = f"acct_{uuid.uuid4().hex[:12]}"
            if candidate not in self._profiles:
                return candidate
        raise RuntimeError("Unable to allocate unique profile_id")

    def _load_json_dict(self, path: str, *, quarantine_on_corrupt: bool = False) -> dict[str, Any] | None:
        if not os.path.isfile(path) or os.path.islink(path):
            return None
        try:
            with open(path, encoding="utf-8") as f:
                data = json.load(f)
            if not isinstance(data, dict):
                if quarantine_on_corrupt:
                    quarantine_corrupt_file(path)
                return None
            return data
        except json.JSONDecodeError:
            if quarantine_on_corrupt:
                quarantine_corrupt_file(path)
            return None
        except OSError:
            return None

    def load_or_migrate(
        self,
        legacy_settings: dict[str, Any] | None = None,
        tokens_file: str | None = None,
    ) -> dict[str, Any]:
        """Load profiles.json or idempotently migrate legacy tokens.json to the 'default' profile (D-16)."""
        if os.path.exists(self._profiles_file):
            raw = self._load_json_dict(self._profiles_file, quarantine_on_corrupt=True)
            if raw is not None:
                self._schema_version = int(raw.get("schema_version") or PROFILE_SCHEMA_VERSION)
                raw_profiles = raw.get("profiles")
                loaded: dict[str, dict[str, Any]] = {}
                if isinstance(raw_profiles, dict):
                    for raw_pid, raw_entry in raw_profiles.items():
                        if not isinstance(raw_entry, dict):
                            continue
                        try:
                            pid = sanitize_profile_id(raw_pid)
                        except ValueError:
                            continue
                        loaded[pid] = _make_empty_profile_entry(
                            pid,
                            spotify_user_id=raw_entry.get("spotify_user_id"),
                            display_name=raw_entry.get("display_name", ""),
                            nickname=raw_entry.get("nickname", ""),
                            avatar_url=raw_entry.get("avatar_url", ""),
                            spotify_client_id=raw_entry.get("spotify_client_id", ""),
                            scopes_version=raw_entry.get("scopes_version", 0),
                            added_at=raw_entry.get("added_at"),
                            last_used_at=raw_entry.get("last_used_at"),
                            linked_steam_id64=raw_entry.get("linked_steam_id64"),
                            linked_steam_name=raw_entry.get("linked_steam_name"),
                            liked_cache=raw_entry.get("liked_cache"),
                            recently_played=raw_entry.get("recently_played"),
                            pinned_playlists=raw_entry.get("pinned_playlists"),
                            search_history=raw_entry.get("search_history"),
                            playlist_folders=raw_entry.get("playlist_folders"),
                        )
                self._profiles = loaded
                active = raw.get("active_profile_id")
                if isinstance(active, str) and active in self._profiles:
                    self._active_profile_id = active
                else:
                    self._active_profile_id = self._pick_most_recent_profile_id()
                return self._snapshot_state(migrated=False)

        # profiles.json absent (or was corrupt and quarantined) -> check legacy tokens.json
        src_tokens_path = tokens_file or self._legacy_tokens_file
        legacy_tokens = self._load_json_dict(src_tokens_path, quarantine_on_corrupt=False)
        token_payload = _extract_token_payload(legacy_tokens)

        self._profiles = {}
        self._active_profile_id = None
        migrated = False

        if _has_usable_tokens(token_payload):
            bak_path = f"{src_tokens_path}.migrated.bak"
            if not os.path.exists(bak_path):
                atomic_write_json(bak_path, token_payload, mode=0o600)

            shared = legacy_settings if isinstance(legacy_settings, dict) else {}
            entry = _make_empty_profile_entry(
                DEFAULT_PROFILE_ID,
                spotify_client_id=str(shared.get("spotify_client_id") or ""),
                scopes_version=int(shared.get("scopes_version") or 0)
                if not isinstance(shared.get("scopes_version"), bool)
                else 0,
                pinned_playlists=shared.get("pinned_playlists")
                if isinstance(shared.get("pinned_playlists"), list)
                else [],
                search_history=shared.get("search_history")
                if isinstance(shared.get("search_history"), list)
                else [],
                playlist_folders=shared.get("playlist_folders")
                if isinstance(shared.get("playlist_folders"), list)
                else [],
            )
            self._profiles[DEFAULT_PROFILE_ID] = entry
            self._active_profile_id = DEFAULT_PROFILE_ID
            self.save_tokens(DEFAULT_PROFILE_ID, token_payload)
            self._save_registry()
            migrated = True
            with contextlib.suppress(Exception):
                decky.logger.info("ProfileManager: migrated legacy tokens.json to 'default' profile.")

        return self._snapshot_state(migrated=migrated)

    def _snapshot_state(self, *, migrated: bool = False) -> dict[str, Any]:
        return {
            "schema_version": self._schema_version,
            "active_profile_id": self._active_profile_id,
            "profiles": self.list_profiles(),
            "migrated": migrated,
        }

    def _pick_most_recent_profile_id(self) -> str | None:
        if not self._profiles:
            return None
        ordered = sorted(
            self._profiles.values(),
            key=lambda p: (float(p.get("last_used_at") or 0.0), str(p.get("added_at") or "")),
            reverse=True,
        )
        return str(ordered[0]["profile_id"])

    def get_active_profile_id(self) -> str | None:
        return self._active_profile_id

    def get_profile(self, profile_id: str) -> dict[str, Any] | None:
        pid = sanitize_profile_id(profile_id)
        entry = self._profiles.get(pid)
        return copy.deepcopy(entry) if entry is not None else None

    def get_active_profile(self) -> dict[str, Any] | None:
        if self._active_profile_id is None:
            return None
        return copy.deepcopy(self._profiles.get(self._active_profile_id))

    def list_profiles(self) -> list[dict[str, Any]]:
        ordered = sorted(
            self._profiles.values(),
            key=lambda p: (
                1 if p["profile_id"] == self._active_profile_id else 0,
                float(p.get("last_used_at") or 0.0),
            ),
            reverse=True,
        )
        result: list[dict[str, Any]] = []
        for entry in ordered:
            item = {
                "profile_id": entry["profile_id"],
                "spotify_user_id": entry.get("spotify_user_id"),
                "display_name": entry.get("display_name") or "",
                "nickname": entry.get("nickname") or "",
                "label": _profile_label(entry),
                "avatar_url": entry.get("avatar_url") or "",
                "spotify_client_id": entry.get("spotify_client_id") or "",
                "scopes_version": int(entry.get("scopes_version") or 0),
                "added_at": entry.get("added_at") or "",
                "last_used_at": float(entry.get("last_used_at") or 0.0),
                "linked_steam_id64": entry.get("linked_steam_id64"),
                "linked_steam_name": entry.get("linked_steam_name"),
                "is_active": entry["profile_id"] == self._active_profile_id,
            }
            result.append(item)
        return result

    def get_tokens(self, profile_id: str | None = None) -> dict[str, Any]:
        target_id = profile_id if profile_id is not None else self._active_profile_id
        if not target_id:
            return {}
        path = self._tokens_path(target_id)
        data = self._load_json_dict(path, quarantine_on_corrupt=True)
        return _extract_token_payload(data)

    def save_tokens(self, profile_id: str, tokens: dict[str, Any]) -> None:
        path = self._tokens_path(profile_id)
        payload = _extract_token_payload(tokens)
        atomic_write_json(path, payload, mode=0o600)

    def set_active_profile(self, profile_id: str) -> dict[str, Any]:
        pid = sanitize_profile_id(profile_id)
        if pid not in self._profiles:
            return {"ok": False, "error": "not_found"}
        self._active_profile_id = pid
        self._profiles[pid]["last_used_at"] = time.time()
        self._save_registry()
        return {
            "ok": True,
            "active_profile_id": pid,
            "profile": copy.deepcopy(self._profiles[pid]),
            "label": _profile_label(self._profiles[pid]),
        }

    def upsert_profile(
        self,
        *,
        spotify_user_id: str | None = None,
        tokens: dict[str, Any] | None = None,
        display_name: str = "",
        avatar_url: str = "",
        nickname: str | None = None,
        spotify_client_id: str | None = None,
        scopes_version: int | None = None,
        profile_id: str | None = None,
        make_active: bool = True,
    ) -> dict[str, Any]:
        """Insert or update a profile, deduplicating by spotify_user_id and enforcing MAX_PROFILES (D-17)."""
        clean_uid = spotify_user_id.strip() if isinstance(spotify_user_id, str) and spotify_user_id.strip() else None

        existing_pid: str | None = None
        if clean_uid:
            for pid, entry in self._profiles.items():
                if entry.get("spotify_user_id") == clean_uid:
                    existing_pid = pid
                    break

        if existing_pid is None and profile_id is not None:
            cand = sanitize_profile_id(profile_id)
            if cand in self._profiles:
                existing_pid = cand

        now_ts = time.time()
        created = False
        if existing_pid is not None:
            target_pid = existing_pid
            entry = self._profiles[target_pid]
            if clean_uid:
                entry["spotify_user_id"] = clean_uid
            if display_name:
                entry["display_name"] = str(display_name).strip()
            if avatar_url:
                entry["avatar_url"] = str(avatar_url).strip()
            if nickname is not None:
                entry["nickname"] = str(nickname).strip()[:MAX_NICKNAME_LENGTH]
            if spotify_client_id is not None:
                entry["spotify_client_id"] = str(spotify_client_id).strip()
            if scopes_version is not None and not isinstance(scopes_version, bool):
                entry["scopes_version"] = int(scopes_version)
            entry["last_used_at"] = now_ts
        else:
            if len(self._profiles) >= MAX_PROFILES:
                return {
                    "ok": False,
                    "error": "max_profiles_reached",
                    "max_profiles": MAX_PROFILES,
                }
            if profile_id is not None:
                target_pid = sanitize_profile_id(profile_id)
            else:
                target_pid = self._generate_profile_id(clean_uid)
            entry = _make_empty_profile_entry(
                target_pid,
                spotify_user_id=clean_uid,
                display_name=display_name,
                nickname=nickname or "",
                avatar_url=avatar_url,
                spotify_client_id=spotify_client_id or "",
                scopes_version=scopes_version or 0,
                last_used_at=now_ts,
            )
            self._profiles[target_pid] = entry
            created = True

        if tokens is not None:
            self.save_tokens(target_pid, tokens)

        if make_active or self._active_profile_id is None:
            self._active_profile_id = target_pid

        self._save_registry()
        return {
            "ok": True,
            "profile_id": target_pid,
            "created": created,
            "active_profile_id": self._active_profile_id,
            "profile": copy.deepcopy(entry),
            "label": _profile_label(entry),
        }

    def remove_profile(self, profile_id: str) -> dict[str, Any]:
        """Remove a profile and its token directory, promoting the next most recent if active (D-18)."""
        pid = sanitize_profile_id(profile_id)
        if pid not in self._profiles:
            return {"ok": False, "error": "not_found"}

        pdir = self._profile_dir(pid)
        if pdir.is_symlink():  # pragma: no cover -- TOCTOU symlink guard after resolve()
            with contextlib.suppress(OSError):
                pdir.unlink()
        elif pdir.is_dir():
            shutil.rmtree(pdir)

        del self._profiles[pid]
        if self._active_profile_id == pid:
            self._active_profile_id = self._pick_most_recent_profile_id()

        self._save_registry()
        return {
            "ok": True,
            "removed_profile_id": pid,
            "active_profile_id": self._active_profile_id,
            "remaining_count": len(self._profiles),
        }

    def rename_profile(self, profile_id: str, nickname: str) -> dict[str, Any]:
        """Set or clear a profile's optional local nickname (capped at 64 chars, D-25)."""
        pid = sanitize_profile_id(profile_id)
        entry = self._profiles.get(pid)
        if entry is None:
            return {"ok": False, "error": "not_found"}
        clean_nick = str(nickname or "").strip()[:MAX_NICKNAME_LENGTH]
        entry["nickname"] = clean_nick
        self._save_registry()
        return {
            "ok": True,
            "profile_id": pid,
            "nickname": clean_nick,
            "label": _profile_label(entry),
        }

    def backfill_me_metadata(
        self,
        profile_id: str,
        spotify_user_id: str,
        display_name: str = "",
        avatar_url: str = "",
    ) -> dict[str, Any]:
        """Populate Spotify /me metadata on an existing profile (e.g. migrated 'default')."""
        pid = sanitize_profile_id(profile_id)
        entry = self._profiles.get(pid)
        if entry is None:
            return {"ok": False, "error": "not_found"}
        if spotify_user_id:
            entry["spotify_user_id"] = str(spotify_user_id).strip()
        if display_name:
            entry["display_name"] = str(display_name).strip()
        if avatar_url:
            entry["avatar_url"] = str(avatar_url).strip()
        self._save_registry()
        return {
            "ok": True,
            "profile_id": pid,
            "profile": copy.deepcopy(entry),
            "label": _profile_label(entry),
        }

    def get_profile_storage_breakdown(self) -> list[dict[str, Any]]:
        """Return per-profile byte usage summary for StorageDashboardCard (D-21)."""
        items: list[dict[str, Any]] = []
        for pid, entry in self._profiles.items():
            try:
                pdir = str(self._profile_dir(pid))
            except ValueError:
                continue
            token_bytes = _dir_size_bytes(pdir)
            meta_bytes = len(json.dumps(entry).encode("utf-8"))
            items.append(
                {
                    "profile_id": pid,
                    "label": _profile_label(entry),
                    "bytes": token_bytes + meta_bytes,
                }
            )
        return items

    # ------------------------------------------------------------------
    # Steam User Discovery & 1:1 Linking (D-28)
    # ------------------------------------------------------------------

    def discover_steam_users(self, loginusers_path: str | None = None) -> list[dict[str, Any]]:
        return discover_steam_users(loginusers_path=loginusers_path)

    def link_steam_user(
        self,
        profile_id: str,
        steam_id64: str | None,
        steam_name: str | None = None,
    ) -> dict[str, Any]:
        """Bind or unlink a SteamID64 to a Spotify profile with strict 1:1 move semantics (D-28)."""
        pid = sanitize_profile_id(profile_id)
        entry = self._profiles.get(pid)
        if entry is None:
            return {"ok": False, "error": "not_found"}

        if steam_id64 is None or str(steam_id64).strip() == "":
            entry["linked_steam_id64"] = None
            entry["linked_steam_name"] = None
            self._save_registry()
            return {
                "ok": True,
                "profile_id": pid,
                "linked_steam_id64": None,
                "linked_steam_name": None,
                "moved_from_profile_id": None,
                "moved_from_name": None,
            }

        clean_steam_id = str(steam_id64).strip()
        if not _STEAM_ID64_RE.fullmatch(clean_steam_id):
            return {"ok": False, "error": "invalid_steam_id64"}

        moved_from_profile_id: str | None = None
        moved_from_name: str | None = None
        for other_pid, other_entry in self._profiles.items():
            if other_pid != pid and other_entry.get("linked_steam_id64") == clean_steam_id:
                moved_from_profile_id = other_pid
                moved_from_name = _profile_label(other_entry)
                other_entry["linked_steam_id64"] = None
                other_entry["linked_steam_name"] = None

        entry["linked_steam_id64"] = clean_steam_id
        entry["linked_steam_name"] = str(steam_name).strip() if steam_name else clean_steam_id
        self._save_registry()
        return {
            "ok": True,
            "profile_id": pid,
            "linked_steam_id64": entry["linked_steam_id64"],
            "linked_steam_name": entry["linked_steam_name"],
            "moved_from_profile_id": moved_from_profile_id,
            "moved_from_name": moved_from_name,
        }

    def find_profile_by_steam_id(self, steam_id64: str) -> dict[str, Any] | None:
        if not isinstance(steam_id64, str):
            return None
        clean = steam_id64.strip()
        if not _STEAM_ID64_RE.fullmatch(clean):
            return None
        for entry in self._profiles.values():
            if entry.get("linked_steam_id64") == clean:
                return copy.deepcopy(entry)
        return None
