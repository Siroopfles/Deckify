"""Spotify multi-account profile token updates, switching, and Steam user auto-switch."""

import asyncio
import contextlib
import time
from collections import OrderedDict
from collections.abc import Callable
from typing import Any

from py_modules.core.config import CURRENT_SCOPES_VERSION
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.core.storage import get_active_storage
from py_modules.domains.playback.fsm import get_playback_fsm
from py_modules.integrations.spotify.auth import _get_token_lifecycle_lock
from py_modules.integrations.spotify.client import _spotify_api_request
from py_modules.integrations.spotify.oauth_html import _completion_page_html


def _default_m(name: str, default: Any, plugin_or_ctx: Any = None) -> Any:
    from py_modules.core.app_context import resolve_dep

    return resolve_dep(name, default, plugin_or_ctx)


def _update_active_profile_tokens(plugin: Any, updates: dict[str, Any], action: str, *, decky_mod: Any = None) -> None:
    _decky = decky_mod or decky
    pm = getattr(plugin, "_profiles_manager", None)
    if pm is None:
        return
    active_id = pm.get_active_profile_id()
    if not active_id:
        return
    try:
        existing = pm.get_tokens(active_id)
        updated = dict(existing) if isinstance(existing, dict) else {}
        updated.update(updates)
        pm.save_tokens(active_id, updated)
    except Exception as pm_err:
        _decky.logger.warning("Failed to %s on profile %s: %s", action, active_id, pm_err)


def _get_profile_switch_lock(plugin: Any, *, get_lock: Callable[[Any], Any] | None = None):
    # INT-03: profile switch serializes on the unified token lifecycle lock.
    _get_lock = get_lock or _get_token_lifecycle_lock
    return _get_lock(plugin)


async def complete_add_account_profile(
    plugin: Any,
    token_data: dict[str, Any],
    client_id: str,
    writer: asyncio.StreamWriter,
    *,
    m_fn: Callable[..., Any] | None = None,
    exec_fn: Callable[..., Any] | None = None,
    api_request_fn: Callable[..., Any] | None = None,
    time_mod: Any = None,
    decky_mod: Any = None,
    completion_html_fn: Callable[[str], str] | None = None,
    schedule_stop_fn: Callable[[Any], None] | None = None,
    scopes_version: int = CURRENT_SCOPES_VERSION,
) -> None:
    """Verify /v1/me for a newly authorized account and upsert it into ProfileManager."""
    _m = m_fn or _default_m
    _exec_fn = exec_fn or _exec
    _api_req = api_request_fn or _spotify_api_request
    _time = time_mod or time
    _decky = decky_mod or decky
    _comp_html = completion_html_fn or _completion_page_html

    candidate_access = str(token_data.get("access_token") or "").strip()
    if not candidate_access:
        await plugin._send_http_response(writer, 500, "Spotify did not return an access token.")
        return
    try:
        me = await _m("_exec", _exec_fn)(
            _m("_spotify_api_request", _api_req),
            "me",
            candidate_access,
            "GET",
        )
    except Exception as me_err:
        _decky.logger.warning("add_account /v1/me lookup failed: %s", me_err)
        await plugin._send_http_response(writer, 502, "Failed to verify Spotify account profile.")
        return
    if not isinstance(me, dict) or not str(me.get("id") or "").strip():
        await plugin._send_http_response(writer, 502, "Spotify returned an invalid account profile.")
        return

    pm = getattr(plugin, "_profiles_manager", None)
    if pm is None:
        await plugin._send_http_response(writer, 500, "Profile manager is unavailable.")
        return

    spotify_user_id = str(me["id"]).strip()
    display_name = str(me.get("display_name") or "").strip()
    images = me.get("images") or []
    avatar_url = (
        str(images[0].get("url") or "").strip()
        if isinstance(images, list) and images and isinstance(images[0], dict)
        else ""
    )
    now_ts = _m("time", _time).time()
    candidate_tokens = {
        "access_token": candidate_access,
        "refresh_token": token_data.get("refresh_token"),
        "token_expires_at": now_ts + token_data.get("expires_in", 3600) - 60,
        "spotify_client_id": client_id,
        "scopes_version": scopes_version,
    }
    upsert_res = pm.upsert_profile(
        spotify_user_id=spotify_user_id,
        tokens=candidate_tokens,
        display_name=display_name,
        avatar_url=avatar_url,
        spotify_client_id=client_id,
        scopes_version=scopes_version,
        make_active=False,
    )
    if not upsert_res.get("ok"):
        err_code = upsert_res.get("error") or "upsert_failed"
        msg = (
            "Maximum of 5 Spotify profiles reached. Remove an existing profile first."
            if err_code == "max_profiles_reached"
            else f"Could not save Spotify profile: {err_code}"
        )
        await plugin._send_http_response(writer, 400, msg)
        return

    await plugin._send_html(writer, 200, _comp_html("Account Added"))
    await _decky.emit(
        "profiles_changed",
        {
            "active_profile_id": pm.get_active_profile_id(),
            "profiles": pm.list_profiles(),
            "added_profile_id": upsert_res.get("profile_id"),
            "created": bool(upsert_res.get("created")),
        },
    )
    _decky.logger.info(
        "OAuth add_account complete (profile_id=%s, created=%s)",
        upsert_res.get("profile_id"),
        bool(upsert_res.get("created")),
    )
    if schedule_stop_fn is not None:
        schedule_stop_fn(plugin)


async def switch_active_profile(
    plugin: Any,
    profile_id: str,
    *,
    get_storage: Callable[[], Any] | None = None,
    get_fsm: Callable[[Any], Any] | None = None,
    emit: Callable[..., Any] | None = None,
    get_lock: Callable[[Any], Any] | None = None,
    decky_mod: Any = None,
) -> dict[str, Any]:
    """Safely switch active Spotify profile under an asyncio.Lock without killing librespot (D-23, D-25)."""
    _get_storage = get_storage or get_active_storage
    _get_fsm = get_fsm or get_playback_fsm
    _decky = decky_mod or decky
    _emit = emit or _decky.emit
    lock = _get_profile_switch_lock(plugin, get_lock=get_lock)
    async with lock:
        pm = getattr(plugin, "_profiles_manager", None)
        if pm is None:
            return {"ok": False, "error": "Profile manager unavailable"}

        try:
            target_tokens = pm.get_tokens(profile_id)
        except ValueError as exc:
            return {"ok": False, "error": str(exc)}

        # Verify profile exists before mutating playback or caches
        profiles = pm.list_profiles()
        target_public = next((p for p in profiles if p.get("profile_id") == profile_id), None)
        if target_public is None:
            return {"ok": False, "error": "not_found"}

        # 1. Pause active Spotify playback best-effort
        if getattr(plugin, "_poll_play_state", None) == "playing":
            try:
                from py_modules.domains.playback import controls as playback_controls

                await playback_controls.control_playback(plugin, "pause")
            except Exception as exc:
                _decky.logger.debug("switch_active_profile pause failed: %s", exc)

        # 2. Flush coalesced SQLite writes before changing profile namespace
        storage = getattr(plugin, "_storage", None) or _get_storage()
        if storage is not None and hasattr(storage, "flush_all_coalesced"):
            with contextlib.suppress(Exception):
                storage.flush_all_coalesced(reason="profile_switch")

        # 3. Clear per-profile in-memory caches
        plugin._liked_cache = OrderedDict()
        plugin._is_liked = False
        plugin._poll_play_state = None
        plugin._poll_track_id = None
        plugin._poll_progress_ms = 0
        plugin._poll_duration_ms = 0
        plugin._track_meta = None
        plugin._context_uri = ""
        plugin._active_device = None
        plugin._last_event = None

        # 4. Activate profile in ProfileManager and swap active token state
        set_res = pm.set_active_profile(profile_id)
        if not set_res.get("ok"):
            return set_res

        plugin._access_token = target_tokens.get("access_token")
        plugin._refresh_token = target_tokens.get("refresh_token")
        plugin._token_expires_at = float(target_tokens.get("token_expires_at") or 0)
        plugin._token_retry_at = 0
        settings = getattr(plugin, "_settings", None)
        if isinstance(settings, dict):
            if "scopes_version" in target_public and not isinstance(target_public.get("scopes_version"), bool):
                settings["scopes_version"] = int(target_public.get("scopes_version") or 0)
            profile_client_id = str(
                target_public.get("spotify_client_id") or target_tokens.get("spotify_client_id") or ""
            ).strip()
            if profile_client_id:
                settings["spotify_client_id"] = profile_client_id

        # 5. Update SQLite active profile namespace
        if storage is not None and hasattr(storage, "set_active_profile_id"):
            with contextlib.suppress(Exception):
                storage.set_active_profile_id(profile_id)

        # 6. Reset PlaybackStateMachine to idle WITHOUT hard-killing librespot/spotify_client
        fsm = _get_fsm(plugin)
        if fsm is not None:
            audio_backend = (
                (settings or {}).get("audio_backend", "librespot")
                if isinstance(settings, dict)
                else "librespot"
            )
            fsm.apply_event(
                source="system",
                state="idle",
                position_ms=0,
                duration_ms=0,
                audio_backend=audio_backend,
            )

        updated_profiles = pm.list_profiles()
        public_profile = next((p for p in updated_profiles if p.get("profile_id") == profile_id), target_public)
        await _emit(
            "profiles_changed",
            {
                "active_profile_id": profile_id,
                "profiles": updated_profiles,
                "switched": True,
            },
        )
        _decky.logger.info("Switched active Spotify profile to %s", profile_id)
        return {
            "ok": True,
            "active_profile_id": profile_id,
            "profile": public_profile,
        }


async def handle_active_steam_user(
    plugin: Any,
    steam_id64: str,
    *,
    switch_fn: Callable[..., Any] | None = None,
    get_storage: Callable[[], Any] | None = None,
    get_fsm: Callable[[Any], Any] | None = None,
    emit: Callable[..., Any] | None = None,
    get_lock: Callable[[Any], Any] | None = None,
    decky_mod: Any = None,
) -> dict[str, Any]:
    """Auto-switch to the Spotify profile linked to steam_id64 if different from active (D-28)."""
    pm = getattr(plugin, "_profiles_manager", None)
    if pm is None or not isinstance(steam_id64, str) or not steam_id64.strip():
        return {"ok": True, "switched": False, "reason": "unlinked"}
    clean_id = steam_id64.strip()
    target = pm.find_profile_by_steam_id(clean_id)
    if target is None:
        return {"ok": True, "switched": False, "reason": "unlinked"}
    target_pid = target["profile_id"]
    if target_pid == pm.get_active_profile_id():
        return {"ok": True, "switched": False, "reason": "already_active", "profile_id": target_pid}
    if switch_fn is not None:
        res = await switch_fn(plugin, target_pid)
    else:
        res = await switch_active_profile(
            plugin, target_pid,
            get_storage=get_storage, get_fsm=get_fsm,
            emit=emit, get_lock=get_lock, decky_mod=decky_mod,
        )
    return {**res, "switched": bool(res.get("ok")), "steam_id64": clean_id}


async def backfill_active_profile_metadata(
    plugin: Any,
    *,
    m_fn: Callable[..., Any] | None = None,
    exec_fn: Callable[..., Any] | None = None,
    api_request_fn: Callable[..., Any] | None = None,
    decky_mod: Any = None,
) -> dict[str, Any]:
    """Run a single /v1/me lookup to populate a legacy-migrated 'default' profile."""
    _m = m_fn or _default_m
    _exec_fn = exec_fn or _exec
    _api_req = api_request_fn or _spotify_api_request
    _decky = decky_mod or decky
    pm = getattr(plugin, "_profiles_manager", None)
    if pm is None:
        return {"ok": False, "reason": "no_profiles_manager"}
    active_profile = pm.get_active_profile()
    if (
        not isinstance(active_profile, dict)
        or active_profile.get("profile_id") != "default"
        or active_profile.get("spotify_user_id")
    ):
        return {"ok": True, "skipped": True}
    ensure_token = getattr(plugin, "_ensure_token", None)
    token = await ensure_token() if callable(ensure_token) else getattr(plugin, "_access_token", None)
    if not token:
        return {"ok": False, "reason": "no_token"}
    try:
        me = await _m("_exec", _exec_fn)(_m("_spotify_api_request", _api_req), "me", token, "GET")
    except Exception as exc:
        _decky.logger.debug("backfill_me_metadata /v1/me lookup skipped: %s", exc)
        return {"ok": False, "reason": "me_lookup_failed"}
    if not isinstance(me, dict) or not str(me.get("id") or "").strip():
        return {"ok": False, "reason": "invalid_me_response"}
    uid = str(me["id"]).strip()
    display_name = str(me.get("display_name") or "").strip()
    images = me.get("images") or []
    avatar_url = (
        str(images[0].get("url") or "").strip()
        if isinstance(images, list) and images and isinstance(images[0], dict)
        else ""
    )
    res = pm.backfill_me_metadata("default", uid, display_name=display_name, avatar_url=avatar_url)
    if res.get("ok"):
        _decky.logger.info("Backfilled Spotify /me metadata for legacy 'default' profile")
    return res
