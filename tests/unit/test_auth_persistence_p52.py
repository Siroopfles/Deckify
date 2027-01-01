"""Focused Phase 52 unit tests for AUTH-01..AUTH-05 persistence and token lifecycle."""

from __future__ import annotations

import asyncio
import io
import json
import os
import urllib.error
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from py_modules.core import config, lifecycle_orchestrator, privacy
from py_modules.core.profiles import ProfileManager
from py_modules.integrations.spotify import oauth_profiles, oauth_server
from py_modules.rpc.settings_mixin import SettingsRpcMixin


def _make_writer() -> MagicMock:
    writer = MagicMock()
    writer.drain = AsyncMock()
    writer.wait_closed = AsyncMock()
    writer.write = MagicMock()
    writer.close = MagicMock()
    return writer


def _make_plugin(tmp_path: Path, pm: ProfileManager | None = None, **overrides) -> SimpleNamespace:
    settings = {
        "spotify_client_id": "global_client_id_000000000000000",
        "scopes_version": 1,
        "access_token": "stale_at",
        "refresh_token": "stale_rt",
        "token_expires_at": 0,
    }
    defaults = dict(
        _settings=settings,
        _profiles_manager=pm,
        _access_token=None,
        _refresh_token=None,
        _token_expires_at=0,
        _token_retry_at=0,
        _token_refresh_lock=asyncio.Lock(),
        _oauth_purpose="login",
        _oauth_client_id=None,
        _oauth_redirect_uri="https://127.0.0.1:39281/callback",
        _start_api_poll=MagicMock(),
        _stop_api_poll=AsyncMock(),
        _send_html=AsyncMock(),
        _send_http_response=AsyncMock(),
        _stop_oauth_server=AsyncMock(),
    )
    defaults.update(overrides)
    return SimpleNamespace(**defaults)


@pytest.mark.asyncio
async def test_auth01_scopes_version_authoritative_on_startup_switch_and_save(tmp_path: Path) -> None:
    """AUTH-01: active profile registry scopes_version wins on startup, switch, and survives _save_settings_impl."""
    settings_dir = tmp_path / "settings"
    settings_dir.mkdir()
    settings_file = settings_dir / "settings.json"
    pm = ProfileManager(str(settings_dir))
    pm.upsert_profile(
        profile_id="alice",
        spotify_user_id="alice_uid",
        tokens={"access_token": "a_at", "refresh_token": "a_rt", "token_expires_at": 9999999999},
        spotify_client_id="alice_cid",
        scopes_version=config.CURRENT_SCOPES_VERSION,
        make_active=True,
    )
    pm.upsert_profile(
        profile_id="bob",
        spotify_user_id="bob_uid",
        tokens={"access_token": "b_at", "refresh_token": "b_rt", "token_expires_at": 9999999999},
        spotify_client_id="bob_cid",
        scopes_version=3,
        make_active=False,
    )

    plugin = _make_plugin(tmp_path, pm=None)
    plugin._settings["scopes_version"] = 2
    lifecycle_orchestrator._init_profiles_and_local_media(plugin, config.decky, str(settings_dir))
    assert plugin._settings["scopes_version"] == config.CURRENT_SCOPES_VERSION
    assert plugin._settings["spotify_client_id"] == "alice_cid"

    # Survives _save_settings_impl -> _load_settings round-trip
    config._save_settings_impl(plugin._settings, str(settings_file))
    reloaded = config._load_settings(str(settings_file))
    assert reloaded["scopes_version"] == config.CURRENT_SCOPES_VERSION

    # Switch to bob -> bob's scopes_version and spotify_client_id win
    emit_mock = AsyncMock()
    res = await oauth_profiles.switch_active_profile(
        plugin, "bob", emit=emit_mock, get_storage=lambda: None, get_fsm=lambda _: None
    )
    assert res["ok"] is True
    assert plugin._settings["scopes_version"] == 3
    assert plugin._settings["spotify_client_id"] == "bob_cid"


@pytest.mark.asyncio
async def test_auth02_login_callback_updates_active_profile_and_emits_profiles_changed(tmp_path: Path) -> None:
    """AUTH-02: purpose='login' updates active profile tokens, scopes_version, and emits profiles_changed."""
    settings_dir = tmp_path / "settings"
    settings_dir.mkdir()
    pm = ProfileManager(str(settings_dir))
    pm.upsert_profile(
        profile_id="default",
        spotify_user_id="user_1",
        tokens={"access_token": "old_at", "refresh_token": "old_rt", "token_expires_at": 100},
        spotify_client_id="old_cid",
        scopes_version=2,
        make_active=True,
    )
    plugin = _make_plugin(tmp_path, pm=pm)
    writer = _make_writer()
    emit_mock = AsyncMock()
    token_resp = {"access_token": "new_at", "refresh_token": "new_rt", "expires_in": 3600}

    with (
        patch.object(oauth_server, "_spotify_token_request", return_value=token_resp),  # -- mock internal seam
        patch.object(oauth_server, "_save_settings"),  # -- mock internal seam
        patch.object(oauth_server, "_schedule_oauth_stop"),  # -- mock internal seam
        patch.object(oauth_server.decky, "emit", emit_mock),
    ):
        await oauth_server._complete_oauth_callback(plugin, "code123", "verifier123", writer)

    saved_tokens = pm.get_tokens("default")
    assert saved_tokens["access_token"] == "new_at"
    assert saved_tokens["refresh_token"] == "new_rt"
    active_entry = pm.get_active_profile()
    assert active_entry is not None
    assert active_entry["scopes_version"] == config.CURRENT_SCOPES_VERSION
    assert active_entry["spotify_client_id"] == "old_cid"
    emitted_events = [call.args[0] for call in emit_mock.await_args_list]
    assert "profiles_changed" in emitted_events
    assert "oauth_complete" in emitted_events


@pytest.mark.asyncio
async def test_auth03_ensure_token_prefers_active_profile_client_id(tmp_path: Path) -> None:
    """AUTH-03: _ensure_token prefers active profile spotify_client_id over global settings."""
    settings_dir = tmp_path / "settings"
    settings_dir.mkdir()
    pm = ProfileManager(str(settings_dir))
    pm.upsert_profile(
        profile_id="acct1",
        spotify_user_id="uid1",
        tokens={"access_token": "expired_at", "refresh_token": "rt1", "token_expires_at": 1},
        spotify_client_id="profile_specific_cid",
        scopes_version=config.CURRENT_SCOPES_VERSION,
        make_active=True,
    )
    plugin = _make_plugin(
        tmp_path,
        pm=pm,
        _access_token="expired_at",
        _refresh_token="rt1",
        _token_expires_at=1,
    )
    plugin._settings["spotify_client_id"] = "global_fallback_cid"
    captured: dict = {}

    def _fake_token_request(payload: dict) -> dict:
        captured.update(payload)
        return {"access_token": "refreshed_at", "refresh_token": "rt2", "expires_in": 3600}

    with (
        patch.object(oauth_server, "_spotify_token_request", side_effect=_fake_token_request),  # -- mock internal seam
        patch.object(oauth_server, "_save_settings"),  # -- mock internal seam
    ):
        token = await oauth_server._ensure_token(plugin)

    assert token == "refreshed_at"
    assert captured["client_id"] == "profile_specific_cid"


@pytest.mark.asyncio
@pytest.mark.parametrize("error_code", ["invalid_grant", "invalid_client"])
async def test_auth04_clear_tokens_on_revocation_logout_remove_last_and_factory_reset(
    tmp_path: Path, error_code: str
) -> None:
    """AUTH-04: clear_tokens() removes legacy tokens on logout/revocation/remove-last; factory_reset resets timers."""
    settings_dir = tmp_path / "settings"
    settings_dir.mkdir()
    legacy_tokens = settings_dir / "tokens.json"
    legacy_tokens.write_text(json.dumps({"access_token": "z_at", "refresh_token": "z_rt", "token_expires_at": 99999}))

    pm = ProfileManager(str(settings_dir))
    pm.upsert_profile(
        profile_id="only",
        spotify_user_id="only_uid",
        tokens={"access_token": "at", "refresh_token": "rt", "token_expires_at": 1},
        spotify_client_id="cid",
        scopes_version=config.CURRENT_SCOPES_VERSION,
        make_active=True,
    )
    plugin = _make_plugin(
        tmp_path,
        pm=pm,
        _access_token="at",
        _refresh_token="rt",
        _token_expires_at=1,
    )

    # 1) Revocation branch (invalid_grant / invalid_client)
    http_err = urllib.error.HTTPError(
        url=config.SPOTIFY_TOKEN_URL,
        code=400,
        msg="Bad Request",
        hdrs=None,
        fp=io.BytesIO(json.dumps({"error": error_code}).encode("utf-8")),
    )
    with (
        patch.object(config, "TOKENS_FILE", str(legacy_tokens)),
        patch.object(oauth_server, "_spotify_token_request", side_effect=http_err),  # -- mock internal seam
        patch.object(oauth_server, "_save_settings"),  # -- mock internal seam
        patch.object(oauth_server.decky, "emit", AsyncMock()),
    ):
        assert await oauth_server._ensure_token(plugin) is None
    assert not legacy_tokens.exists()
    assert pm.get_tokens("only").get("access_token") == ""

    # 2) Logout clears legacy tokens.json and active profile tokens
    legacy_tokens.write_text(json.dumps({"access_token": "z_at", "refresh_token": "z_rt", "token_expires_at": 99999}))
    with (
        patch.object(config, "TOKENS_FILE", str(legacy_tokens)),
        patch.object(oauth_server, "_save_settings"),  # -- mock internal seam
    ):
        res = await oauth_server._logout_spotify_locked(plugin)
    assert res["ok"] is True
    assert not legacy_tokens.exists()

    # 3) Removing the last profile calls clear_tokens()
    legacy_tokens.write_text(json.dumps({"access_token": "z_at", "refresh_token": "z_rt", "token_expires_at": 99999}))
    mixin = SettingsRpcMixin()
    mixin._profiles_manager = pm
    mixin._storage = None
    mixin._settings = {}
    with (
        patch.object(config, "TOKENS_FILE", str(legacy_tokens)),
        patch("py_modules.rpc.settings_mixin.decky.emit", AsyncMock()),
    ):
        rm_res = await mixin.remove_profile("only")
    assert rm_res["ok"] is True
    assert not legacy_tokens.exists()

    # 4) factory_reset resets _token_expires_at and _token_retry_at
    plugin._token_expires_at = 123456
    plugin._token_retry_at = 654321
    paths = {
        "config_dir": str(settings_dir),
        "tokens_path": str(legacy_tokens),
        "settings_path": str(settings_dir / "settings.json"),
        "db_path": str(settings_dir / "deckify.db"),
        "cache_dir": str(tmp_path / "cache"),
        "backups_dir": str(settings_dir / "backups"),
    }
    os.makedirs(paths["cache_dir"], exist_ok=True)
    fr_res = await privacy.factory_reset(plugin, preserve_backups=True, paths=paths)
    assert fr_res["ok"] is True
    assert plugin._token_expires_at == 0
    assert plugin._token_retry_at == 0


@pytest.mark.asyncio
async def test_auth05_missing_access_token_refreshes_and_backfill_runs_once(tmp_path: Path) -> None:
    """AUTH-05: missing _access_token refreshes; backfill_me_metadata runs once for legacy default."""
    settings_dir = tmp_path / "settings"
    settings_dir.mkdir()
    pm = ProfileManager(str(settings_dir))
    pm.upsert_profile(
        profile_id="default",
        spotify_user_id=None,
        tokens={"access_token": "", "refresh_token": "valid_rt", "token_expires_at": 9999999999},
        spotify_client_id="cid_default",
        scopes_version=config.CURRENT_SCOPES_VERSION,
        make_active=True,
    )
    plugin = _make_plugin(
        tmp_path,
        pm=pm,
        _access_token=None,
        _refresh_token="valid_rt",
        _token_expires_at=9999999999,
    )

    with (
        patch.object(
            oauth_server,
            "_spotify_token_request",
            return_value={"access_token": "fresh_at", "expires_in": 3600},
        ),
        patch.object(oauth_server, "_save_settings"),  # -- mock internal seam
    ):
        token = await oauth_server._ensure_token(plugin)
    assert token == "fresh_at"
    assert plugin._access_token == "fresh_at"

    # backfill_me_metadata populates legacy default once, then skips subsequent calls
    api_mock = MagicMock(
        return_value={
            "id": "legacy_user_42",
            "display_name": "Legacy User",
            "images": [{"url": "https://i.scdn.co/avatar.jpg"}],
        }
    )
    first = await oauth_profiles.backfill_active_profile_metadata(plugin, api_request_fn=api_mock)
    assert first["ok"] is True
    assert pm.get_active_profile()["spotify_user_id"] == "legacy_user_42"
    assert pm.get_active_profile()["display_name"] == "Legacy User"
    assert api_mock.call_count == 1

    second = await oauth_profiles.backfill_active_profile_metadata(plugin, api_request_fn=api_mock)
    assert second["ok"] is True
    assert second.get("skipped") is True
    assert api_mock.call_count == 1

    # _schedule_legacy_profile_backfill skips once spotify_user_id is set
    backfill_spy = AsyncMock()
    plugin._backfill_active_profile_metadata = backfill_spy
    plugin._supervisor = None
    lifecycle_orchestrator._schedule_legacy_profile_backfill(plugin, config.decky)
    assert backfill_spy.await_count == 0
