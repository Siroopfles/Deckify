"""Official Spotify Client (Flatpak + virtual KWin) lifecycle helpers."""

import asyncio
import contextlib
import glob
import os
import re
import subprocess
import time

from py_modules.core.config import (
    SPOTIFY_CDP_PORT,
    SPOTIFY_CLIENT_CONFIG_DIR,
    SPOTIFY_FLATPAK_ID,
)
from py_modules.core.decky_shim import DECK_UID, decky
from py_modules.core.process import _build_deck_command, _exec
from py_modules.core.supervisor import register_supervised_process, unregister_supervised_process
from py_modules.domains.audio.engine import _cdp_evaluate, _update_spotify_prefs_content
from py_modules.integrations.cdp import client as _cdp_client

_KWIN_BIN = "/usr/bin/kwin_wayland"
_FLATPAK_BIN = "/usr/bin/flatpak"

_SETTINGS_API_LOOKUP_JS = """
      const mainEl = document.getElementById('main');
      if (!mainEl) return false;
      const rk = Object.keys(mainEl).find(k => k.startsWith('__reactContainer'));
      const q = [mainEl[rk]];
      const visited = new Set();
      let reg = null;
      while (q.length > 0 && visited.size < 1000) {
        const curr = q.shift();
        if (!curr || visited.has(curr)) continue;
        visited.add(curr);
        let m = curr.memoizedState;
        while (m) {
          if (m.memoizedState && typeof m.memoizedState === 'object') {
            const val = m.memoizedState;
            if (val._map && val._map instanceof Map) { reg = val._map; break; }
            if (val.value && typeof val.value.getRegistry === 'function') {
              reg = val.value.getRegistry()._map; break;
            }
          }
          m = m.next;
        }
        if (reg) break;
        if (curr.child) q.push(curr.child);
        if (curr.sibling) q.push(curr.sibling);
      }
      if (!reg) return false;
"""


def _default_m(name: str, default, plugin_or_ctx=None):
    from py_modules.core.app_context import resolve_dep

    return resolve_dep(name, default, plugin_or_ctx)


def _write_spotify_client_prefs(
    self,
    *,
    m_fn=None,
    os_mod=None,
    decky_mod=None,
    config_dir=None,
    update_prefs_fn=None,
) -> None:
    """Write audio quality and playback settings to the Official Spotify Client prefs files."""
    _m = m_fn or _default_m
    _os = os_mod or os
    _decky = decky_mod or decky
    _cfg_dir = SPOTIFY_CLIENT_CONFIG_DIR if config_dir is None else config_dir
    _update_prefs = update_prefs_fn or _update_spotify_prefs_content
    try:
        if _os.path.islink(_m("SPOTIFY_CLIENT_CONFIG_DIR", _cfg_dir)):
            _decky.logger.warning("Refusing to write Spotify prefs through symlinked config dir")
            return
        _os.makedirs(_m("SPOTIFY_CLIENT_CONFIG_DIR", _cfg_dir), exist_ok=True)
        quality = str(self._settings.get("audio_quality", "320")).lower()
        gapless = bool(self._settings.get("gapless", True))
        normalisation = bool(self._settings.get("normalisation", True))
        crossfade_seconds = int(self._settings.get("crossfade_seconds", 0) or 0)

        target_files = [_os.path.join(_m("SPOTIFY_CLIENT_CONFIG_DIR", _cfg_dir), "prefs")]
        users_dir = _os.path.join(_m("SPOTIFY_CLIENT_CONFIG_DIR", _cfg_dir), "Users")
        if _os.path.isdir(users_dir) and not _os.path.islink(users_dir):
            for user_sub in _os.listdir(users_dir):
                sub_path = _os.path.join(users_dir, user_sub)
                if _os.path.isdir(sub_path) and not _os.path.islink(sub_path):
                    target_files.append(_os.path.join(sub_path, "prefs"))

        nofollow = getattr(_os, "O_NOFOLLOW", 0)
        is_root = hasattr(_os, "geteuid") and _os.geteuid() == 0
        for pfile in target_files:
            if _os.path.islink(pfile):
                _decky.logger.warning("Skipping symlinked Spotify prefs file: %s", pfile)
                continue
            existing = ""
            if _m("os", _os).path.isfile(pfile):
                try:
                    rfd = _os.open(pfile, _os.O_RDONLY | nofollow)
                    with _os.fdopen(rfd, "r", encoding="utf-8", errors="ignore") as f:
                        existing = f.read()
                except Exception as _exc:
                    _decky.logger.debug(f"[lifecycle:69] suppressed error: {_exc}")
            updated = _update_prefs(
                existing, quality, gapless, normalisation, crossfade_seconds=crossfade_seconds
            )
            wfd = _os.open(pfile, _os.O_WRONLY | _os.O_CREAT | _os.O_TRUNC | nofollow, 0o600)
            try:
                if is_root and hasattr(_os, "chown"):  # pragma: no cover -- root-only chown on SteamOS
                    with contextlib.suppress(Exception):
                        _os.chown(wfd, DECK_UID, DECK_UID)
                with _os.fdopen(wfd, "w", encoding="utf-8") as f:
                    wfd = -1
                    f.write(updated)
            finally:
                if wfd >= 0:
                    _os.close(wfd)
    except Exception as e:
        _decky.logger.warning("Failed to write Spotify client prefs: %s", e)


async def _sync_spotify_client_quality_cdp(
    self,
    quality: str,
    *,
    m_fn=None,
    decky_mod=None,
    exec_fn=None,
    cdp_eval_fn=None,
    cdp_port: int = SPOTIFY_CDP_PORT,
) -> None:
    """Apply streaming quality live inside the running Official Spotify Client via SettingsAPI."""
    _m = m_fn or _default_m
    _decky = decky_mod or decky
    _exec_fn = exec_fn or _exec
    _cdp_eval = cdp_eval_fn or _cdp_evaluate
    if not self._spotify_client_process or self._spotify_client_process.poll() is not None:
        return
    enum_map = {"96": 2, "160": 3, "320": 4, "lossless": 5}
    q_enum = enum_map.get(str(quality).lower(), 4)
    expr = f"""
    (async () => {{
{_SETTINGS_API_LOOKUP_JS}
      for (const [k, v] of reg.entries()) {{
        if (String(k.description) === 'SettingsAPI') {{
          const s = v.instance;
          if (s.quality && s.quality.streamingQuality && typeof s.quality.streamingQuality.setValue === 'function') {{
            await s.quality.streamingQuality.setValue({q_enum});
            return true;
          }}
        }}
      }}
      return false;
    }})()
    """
    try:
        await _m("_exec", _exec_fn)(_cdp_eval, expr, cdp_port, None, 4.0, timeout=5)
    except Exception as e:
        _decky.logger.debug("CDP quality sync failed: %s", e)


async def _sync_spotify_client_crossfade_cdp(
    self,
    crossfade_seconds: int,
    *,
    m_fn=None,
    decky_mod=None,
    exec_fn=None,
    cdp_eval_fn=None,
    cdp_port: int = SPOTIFY_CDP_PORT,
) -> None:
    """Apply crossfade duration live inside the running Official Spotify Client via SettingsAPI."""
    _m = m_fn or _default_m
    _decky = decky_mod or decky
    _exec_fn = exec_fn or _exec
    _cdp_eval = cdp_eval_fn or _cdp_evaluate
    if not self._spotify_client_process or self._spotify_client_process.poll() is not None:
        return
    cf_sec = max(0, min(12, int(crossfade_seconds)))
    cf_enabled = "true" if cf_sec > 0 else "false"
    cf_ms = cf_sec * 1000
    expr = f"""
    (async () => {{
{_SETTINGS_API_LOOKUP_JS}
      for (const [k, v] of reg.entries()) {{
        if (String(k.description) === 'SettingsAPI') {{
          const s = v.instance;
          try {{
            if (s.audio?.crossfade && typeof s.audio.crossfade.setValue === 'function') {{
              await s.audio.crossfade.setValue({cf_enabled});
            }}
          }} catch (_) {{}}
          try {{
            if (s.audio?.crossfadeTime && typeof s.audio.crossfadeTime.setValue === 'function') {{
              await s.audio.crossfadeTime.setValue({cf_ms});
            }}
          }} catch (_) {{}}
          try {{
            if (s.playback?.crossfade && typeof s.playback.crossfade.setValue === 'function') {{
              await s.playback.crossfade.setValue({cf_sec});
            }}
          }} catch (_) {{}}
          return true;
        }}
      }}
      return false;
    }})()
    """
    try:
        await _m("_exec", _exec_fn)(_cdp_eval, expr, cdp_port, None, 4.0, timeout=5)
    except Exception as e:
        _decky.logger.debug("CDP crossfade sync failed: %s", e)


async def start_spotify_client(
    self,
    *,
    m_fn=None,
    decky_mod=None,
    asyncio_mod=None,
    subprocess_mod=None,
    glob_mod=None,
    build_cmd_fn=None,
    exec_fn=None,
    cdp_client_mod=None,
    flatpak_id: str = SPOTIFY_FLATPAK_ID,
    cdp_port: int = SPOTIFY_CDP_PORT,
) -> dict:
    """Start the Official Spotify Linux Client headless in the background (stopping librespot first)."""
    _m = m_fn or _default_m
    _decky = decky_mod or decky
    _asyncio = asyncio_mod or asyncio
    _subprocess = subprocess_mod or subprocess
    _glob = glob_mod or glob
    _build_cmd = build_cmd_fn or _build_deck_command
    _exec_fn = exec_fn or _exec
    _cdp = cdp_client_mod or _cdp_client

    # Cleanly stop librespot so both engines never run simultaneously
    await self._stop_monitor()
    await self._kill_librespot()

    if self._spotify_client_process and self._spotify_client_process.poll() is None:
        return {"ok": True, "message": "already running", "audio_backend": "spotify_client"}

    await self._kill_spotify_client()
    self._write_spotify_client_prefs()

    is_lossless = self._settings.get("audio_quality") == "lossless" and bool(
        self._settings.get("bit_perfect_clock", True)
    )
    await self._configure_pipewire_clock(is_lossless)

    try:
        before_x = set(_m("glob", _glob).glob("/tmp/.X11-unix/X*"))  # nosec B108 - standard X11 Unix socket directory
        kwin_cmd, kwin_env = _m("_build_deck_command", _build_cmd)(
            [
                _KWIN_BIN,
                "--virtual",
                "--xwayland",
                "--socket",
                "wayland-spotify",
                "--width",
                "1280",
                "--height",
                "800",
            ]
        )
        self._kwin_process = _m("subprocess", _subprocess).Popen(
            kwin_cmd,
            env=kwin_env,
            stdout=_subprocess.DEVNULL,
            stderr=_subprocess.DEVNULL,
            start_new_session=True,
        )
        register_supervised_process(self, self._kwin_process)
        # Wait up to 3s for virtual Xwayland socket
        disp = ":2"
        for _ in range(15):
            await _m("asyncio", _asyncio).sleep(0.2)
            after_x = set(_m("glob", _glob).glob("/tmp/.X11-unix/X*"))  # nosec B108 - standard X11 Unix socket dir
            new_x = sorted(after_x - before_x)
            if new_x:
                candidate = ":" + new_x[0].split("X")[-1]
                if re.fullmatch(r":[0-9]+", candidate):
                    disp = candidate
                break
        if not re.fullmatch(r":[0-9]+", disp):  # pragma: no cover -- disp initialized to :2 and regex-guarded
            disp = ":2"
        self._virtual_display = disp

        sp_cmd, sp_env = _m("_build_deck_command", _build_cmd)(
            [
                _FLATPAK_BIN,
                "run",
                "--nosocket=wayland",
                f"--env=DISPLAY={disp}",
                "--command=/app/extra/bin/spotify",
                flatpak_id,
                f"--remote-debugging-port={cdp_port}",
            ],
            extra_env={"DISPLAY": disp},
        )
        sp_env.pop("WAYLAND_DISPLAY", None)
        _decky.logger.info("Starting Official Spotify Client on virtual display %s", disp)
        self._spotify_client_process = _m("subprocess", _subprocess).Popen(
            sp_cmd,
            env=sp_env,
            stdout=_subprocess.DEVNULL,
            stderr=_subprocess.DEVNULL,
            start_new_session=True,
        )
        register_supervised_process(self, self._spotify_client_process)
    except Exception as e:
        msg = f"Failed to start Official Spotify Client: {e}"
        _decky.logger.error(msg)
        await self._kill_spotify_client()
        await _decky.emit("librespot_status", {"running": False, "error": msg, "audio_backend": "spotify_client"})
        return {"ok": False, "error": msg}

    self._last_event = None
    self._pa_volume_boosted = False
    self._stopping = False
    self._start_monitor()
    ready_res = await _m("_exec", _exec_fn)(_cdp.wait_for_cdp_ready, timeout=12.0)
    if not isinstance(ready_res, dict) or not ready_res.get("ok"):
        _decky.logger.warning(
            "Spotify CDP readiness wait timed out: %s",
            ready_res.get("error") if isinstance(ready_res, dict) else "unknown",
        )
    eq_mgr = getattr(self, "_equalizer_manager", None)
    if eq_mgr is not None and (
        self._settings.get("eq_preset", "flat") != "flat" or getattr(eq_mgr, "has_ephemeral_override", False) is True
    ):
        for attempt in range(3):
            routed = await eq_mgr.on_librespot_started()
            if routed:
                break
            if attempt < 2:
                await _m("asyncio", _asyncio).sleep(0.3)
    await _decky.emit("librespot_status", {"running": True, "error": None, "audio_backend": "spotify_client"})
    _decky.logger.info(
        "Official Spotify Client started, pid=%d display=%s", self._spotify_client_process.pid, self._virtual_display
    )
    return {"ok": True, "pid": self._spotify_client_process.pid, "audio_backend": "spotify_client"}


async def stop_spotify_client(self, *, decky_mod=None) -> dict:
    _decky = decky_mod or decky
    self._stopping = True
    try:
        await self._stop_monitor()
        await self._kill_spotify_client()
        self._last_event = None
        await _decky.emit("librespot_status", {"running": False, "error": None, "audio_backend": "spotify_client"})
        return {"ok": True}
    finally:
        self._stopping = False


def _kill_stale_kwin_spotify(*, m_fn=None, os_mod=None, decky_mod=None, time_mod=None):
    """Terminate orphaned virtual kwin_wayland instances for Deckify's wayland-spotify socket.

    Strictly checks /proc/<pid>/cmdline for 'kwin_wayland', '--virtual', and
    'wayland-spotify' tokens so a real Desktop Mode kwin_wayland or Steam
    compositor is never signalled.
    """
    _m = m_fn or _default_m
    _os = os_mod or os
    _decky = decky_mod or decky
    _time = time_mod or time
    proc_root = "/proc"
    if not _m("os", _os).path.isdir(proc_root):
        return 0
    my_pid = _m("os", _os).getpid()
    killed = 0
    for entry in _m("os", _os).listdir(proc_root):
        if not entry.isdigit():
            continue
        pid = int(entry)
        if pid <= 1 or pid == my_pid:
            continue
        try:
            with open(_os.path.join(proc_root, entry, "cmdline"), "rb") as f:
                raw = f.read()
        except OSError:
            continue
        if not raw:
            continue
        tokens = [t.decode("utf-8", errors="ignore") for t in raw.split(b"\x00") if t]
        if (
            any(_os.path.basename(t) == "kwin_wayland" for t in tokens)
            and "--virtual" in tokens
            and "wayland-spotify" in tokens
        ):
            _decky.logger.info("Stopping stale virtual kwin_wayland pid=%d (wayland-spotify)", pid)
            with contextlib.suppress(ProcessLookupError, PermissionError):
                _m("os", _os).kill(pid, 15)  # SIGTERM
                killed += 1
    if killed:
        _m("time", _time).sleep(0.5)
    return killed


async def _kill_spotify_client(
    self,
    *,
    m_fn=None,
    decky_mod=None,
    subprocess_mod=None,
    build_cmd_fn=None,
    exec_fn=None,
    wait_proc=None,
    kill_stale_fn=None,
    flatpak_id: str = SPOTIFY_FLATPAK_ID,
):
    """Cleanly terminate the Official Spotify Client Flatpak and its virtual KWin display."""
    _m = m_fn or _default_m
    _decky = decky_mod or decky
    _subprocess = subprocess_mod or subprocess
    _build_cmd = build_cmd_fn or _build_deck_command
    _exec_fn = exec_fn or _exec
    _kill_stale = kill_stale_fn or _kill_stale_kwin_spotify

    sp_proc = self._spotify_client_process
    self._spotify_client_process = None
    if sp_proc is not None:
        unregister_supervised_process(self, sp_proc)
    if sp_proc and sp_proc.poll() is None:
        _decky.logger.info("Stopping Official Spotify Client pid=%d", sp_proc.pid)
        try:
            sp_proc.terminate()
            await wait_proc(sp_proc, 3)
        except Exception:
            with contextlib.suppress(Exception):
                sp_proc.kill()
    try:
        cmd, env = _m("_build_deck_command", _build_cmd)([_FLATPAK_BIN, "kill", flatpak_id])
        await _m("_exec", _exec_fn)(lambda: _subprocess.run(cmd, env=env, capture_output=True), timeout=4)
    except Exception as _exc:
        _decky.logger.debug(f"[lifecycle:443] suppressed error: {_exc}")

    kw_proc = self._kwin_process
    self._kwin_process = None
    self._virtual_display = None
    if kw_proc is not None:
        unregister_supervised_process(self, kw_proc)
    if kw_proc and kw_proc.poll() is None:
        try:
            kw_proc.terminate()
            await wait_proc(kw_proc, 3)
        except Exception:
            with contextlib.suppress(Exception):
                kw_proc.kill()
    # Also clean up orphaned virtual kwin_wayland processes from a prior plugin reload
    try:
        await _m("_exec", _exec_fn)(_kill_stale, timeout=3)
    except Exception as _exc:
        _decky.logger.debug(f"[lifecycle] stale kwin cleanup skipped: {_exc}")
