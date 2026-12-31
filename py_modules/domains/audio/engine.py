import base64
import contextlib
import json
import os
import re
import socket
import subprocess
import urllib.parse
import urllib.request

from py_modules.core.config import (
    SPOTIFY_CDP_PORT,
    SPOTIFY_CLIENT_CONFIG_DIR,
    SPOTIFY_FLATPAK_ID,
    _build_deck_command,
)
from py_modules.core.decky_shim import decky
from py_modules.integrations.cdp import library as _cdp_library
from py_modules.integrations.cdp import player as _cdp_player


def _update_spotify_prefs_content(
    existing_text: str,
    audio_quality: str,
    gapless: bool = True,
    normalisation: bool = True,
    crossfade_seconds: int = 0,
) -> str:
    """Update Spotify Desktop Client prefs text with quality, lossless, gapless, normalization, and crossfade settings."""  # noqa: E501
    enum_map = {"96": 2, "160": 3, "320": 4, "lossless": 5}
    q_enum = enum_map.get(str(audio_quality).lower(), 4)
    cf_sec = max(0, min(12, int(crossfade_seconds)))
    desired = {
        "audio.play_bitrate_enumeration": str(q_enum),
        "audio.play_bitrate_non_metered_enumeration": str(q_enum),
        "audio.sync_bitrate_enumeration": str(q_enum),
        "audio.play_bitrate_non_metered_migrated": "true",
        "audio.hifi_upgraded": "true" if str(audio_quality).lower() == "lossless" else "false",
        "audio.gapless_v2": "true" if gapless else "false",
        "audio.normalize_v2": "true" if normalisation else "false",
        "audio.crossfade_v2": "true" if cf_sec > 0 else "false",
        "audio.crossfade.time_v2": str(cf_sec * 1000),
    }
    lines = existing_text.splitlines() if existing_text else []
    seen: set[str] = set()
    out_lines: list[str] = []
    for line in lines:
        stripped = line.strip()
        if "=" in stripped and not stripped.startswith("#"):
            k = stripped.split("=", 1)[0].strip()
            if k in desired:
                out_lines.append(f"{k}={desired[k]}")
                seen.add(k)
                continue
        out_lines.append(line)
    for k, v in desired.items():
        if k not in seen:
            out_lines.append(f"{k}={v}")
    return "\n".join(out_lines) + "\n"


_SINK_NAME_RE = re.compile(r"^[A-Za-z0-9@][A-Za-z0-9._:@/+=-]{0,127}$")
_PACTL_BIN = "/usr/bin/pactl"
_FLATPAK_BIN = "/usr/bin/flatpak"


def _is_valid_sink_name(sink_name: str) -> bool:
    """Validate a PipeWire/PulseAudio sink name against strict allowlist and reject leading '-'."""
    if not isinstance(sink_name, str):
        return False
    target = sink_name.strip()
    if not target or target.startswith("-"):
        return False
    return bool(_SINK_NAME_RE.fullmatch(target))


def _is_denied_ui_stream(low: str) -> bool:
    """Return True if a pactl sink-input block belongs to Steam UI (steamwebhelper / Chromium)."""
    if "steamwebhelper" in low:
        return True
    return any(
        ("application.name" in line or "application.process.binary" in line or "node.name" in line)
        and "chromium" in line
        for line in low.splitlines()
    )


_SINK_IDENTITY_KEYS = ("application.name", "node.name", "application.process.binary")


def _sink_identity_values(low: str) -> set[str]:
    """Exact quoted identity values from a pactl block (lowercased).

    Binary paths reduce to their basename; structured node names such as
    ``alsa_playback.librespot`` also yield the trailing component.
    """
    values: set[str] = set()
    for line in low.splitlines():
        stripped = line.strip()
        for key in _SINK_IDENTITY_KEYS:
            if stripped.startswith(key):
                m = re.search(r'"([^"]*)"', stripped)
                if not m:
                    continue
                val = m.group(1).strip()
                if not val:
                    continue
                values.add(val)
                values.add(os.path.basename(val))
                if "." in val:
                    values.add(val.rsplit(".", 1)[-1])
    return values


def _parse_pactl_sink_inputs(stdout: str) -> dict | None:
    """Parse `pactl list sink-inputs` output for active Spotify or librespot audio stream details.

    DOM-11: identity fields must match exactly (application.name /
    node.name / application.process.binary basename); a media title or
    other free-text field merely containing "spotify"/"librespot" never
    qualifies, and steamwebhelper/Chromium streams are always excluded.
    """
    if not stdout:
        return None
    blocks = re.split(r"(?=Sink Input #\d+)", stdout)
    best: dict | None = None
    for block in blocks:
        if not block.strip():
            continue
        low = block.lower()
        if _is_denied_ui_stream(low):
            continue
        identity = _sink_identity_values(low)
        is_spotify = bool(identity & {"com.spotify.client", "spotify"})
        is_librespot = "librespot" in identity
        if not (is_spotify or is_librespot):
            continue
        spec_m = re.search(r"Sample Specification:\s*([^\r\n]+)", block)
        resample_m = re.search(r"Resample method:\s*([^\r\n]+)", block)
        corked_m = re.search(r"Corked:\s*([^\r\n]+)", block)
        sample_spec = spec_m.group(1).strip() if spec_m else ""
        resample_method = resample_m.group(1).strip() if resample_m else ""
        corked = (corked_m.group(1).strip().lower() == "yes") if corked_m else False

        # Format human-readable label e.g. "24-bit · 44.1 kHz" or "32-bit Float · 48.0 kHz"
        parts = sample_spec.split()
        fmt_raw = parts[0] if parts else ""
        rate_raw = parts[2] if len(parts) > 2 else ""
        fmt_map = {
            "s16le": "16-bit",
            "s24le": "24-bit",
            "s24-32le": "24-bit",
            "s32le": "32-bit",
            "float32le": "32-bit Float",
        }
        fmt_str = fmt_map.get(fmt_raw, fmt_raw)
        rate_str = rate_raw
        if rate_raw.endswith("Hz"):
            try:
                hz = int(rate_raw[:-2])
                rate_str = f"{hz / 1000:.1f} kHz"
            except ValueError:
                pass
        label = f"{fmt_str} · {rate_str}".strip(" ·")
        info = {
            "application": "Spotify Client" if is_spotify else "librespot",
            "sample_spec": sample_spec,
            "format_label": label or sample_spec,
            "resample_method": resample_method,
            "active": not corked,
        }
        if not corked:
            return info
        best = info
    return best


def _get_pactl_sinks() -> list[dict]:
    """Retrieve available audio output sinks via pactl."""
    try:
        cmd, env = _build_deck_command([_PACTL_BIN, "list", "short", "sinks"])
        env.pop("LD_LIBRARY_PATH", None)
        proc = subprocess.run(
            cmd,
            env=env,
            capture_output=True,
            text=True,
            timeout=3,
        )
        if proc.returncode != 0:
            return []
        sinks = []
        for line in proc.stdout.splitlines():
            parts = line.strip().split("\t")
            if len(parts) >= 2:
                sinks.append(
                    {
                        "id": parts[0],
                        "name": parts[1],
                        "module": parts[2] if len(parts) > 2 else "",
                        "spec": parts[3] if len(parts) > 3 else "",
                        "state": parts[4] if len(parts) > 4 else "",
                    }
                )
        return sinks
    except Exception:
        return []


_SPOTIFY_SINK_ALLOWLIST = (
    "librespot",
    "spotify",
    "com.spotify.client",
    "deckify_local_player",
    "deckify_eq_out",
    "effect_output.deckify_eq",
)
_EQ_OUTPUT_TOKENS = ("deckify_eq_out", "effect_output.deckify_eq")


def _is_eq_output_block(low: str) -> bool:
    return bool(_sink_identity_values(low) & set(_EQ_OUTPUT_TOKENS))


def resolve_spotify_sink_input_ids(
    stdout: str,
    pids: set[str] | None = None,
    include_eq_output: bool = True,
    eq_output_only: bool = False,
) -> list[str]:
    """Resolve active Spotify/Deckify sink-input IDs with strict deny-list and allowlist filtering."""
    if not stdout:
        return []

    blocks: list[tuple[str, str]] = []
    curr_id: str | None = None
    curr_lines: list[str] = []
    for raw_line in stdout.splitlines():
        line = raw_line.strip()
        if line.startswith("Sink Input #"):
            if curr_id is not None:
                blocks.append((curr_id, "\n".join(curr_lines)))
            parts = line.split("#", 1)
            candidate = parts[1].strip() if len(parts) > 1 else ""
            curr_id = candidate if candidate.isdigit() else None
            curr_lines = []
        elif curr_id is not None:
            curr_lines.append(line)
    if curr_id is not None:
        blocks.append((curr_id, "\n".join(curr_lines)))

    # Deny-list filter first: never match Steam UI (steamwebhelper / Chromium)
    filtered_blocks: list[tuple[str, str, str]] = []
    for sink_id, block in blocks:
        low = block.lower()
        if _is_denied_ui_stream(low):
            continue
        is_eq_out = _is_eq_output_block(low)
        if eq_output_only and not is_eq_out:
            continue
        if not include_eq_output and is_eq_out:
            continue
        filtered_blocks.append((sink_id, block, low))

    matched: list[str] = []
    seen: set[str] = set()

    # Pass 1: exact verified-PID priority (skipped when eq_output_only).
    # DOM-11: only application.process.id counts -- a PID appearing in a
    # title/property value must never match -- and PIDs must be > 1.
    verified_pids = {
        str(p).strip()
        for p in (pids or set())
        if str(p).strip().isdigit() and int(str(p).strip()) > 1
    }
    if verified_pids and not eq_output_only:
        for sink_id, block, _ in filtered_blocks:
            m = re.search(r'application\.process\.id\s*=\s*"(\d+)"', block)
            if m and m.group(1) in verified_pids and sink_id not in seen:
                seen.add(sink_id)
                matched.append(sink_id)

    # Pass 2: exact identity allowlist fallback on remaining blocks
    for sink_id, _, low in filtered_blocks:
        if sink_id in seen:
            continue
        if _sink_identity_values(low) & set(_SPOTIFY_SINK_ALLOWLIST):
            seen.add(sink_id)
            matched.append(sink_id)

    return matched


def _set_pactl_sink_input(
    target_sink: str,
    pids: set[str] | None = None,
    include_eq_output: bool = True,
    eq_output_only: bool = False,
) -> bool:
    """Move active Spotify/Deckify sink inputs to target_sink without touching Steam UI or game audio."""
    if not _is_valid_sink_name(target_sink):
        return False
    target = target_sink.strip()
    try:
        cmd, env = _build_deck_command([_PACTL_BIN, "list", "sink-inputs"])
        env.pop("LD_LIBRARY_PATH", None)
        proc = subprocess.run(
            cmd,
            env=env,
            capture_output=True,
            text=True,
            timeout=3,
        )
        if proc.returncode != 0:
            return False
        ids = resolve_spotify_sink_input_ids(
            proc.stdout,
            pids,
            include_eq_output=include_eq_output,
            eq_output_only=eq_output_only,
        )
        if not ids:
            decky.logger.debug("No matching Spotify/Deckify sink-inputs found for target %s", target)
            return False
        success = True
        for input_id in ids:
            if not input_id.isdigit():
                continue
            move_cmd, move_env = _build_deck_command([_PACTL_BIN, "move-sink-input", input_id, target])
            move_env.pop("LD_LIBRARY_PATH", None)
            m_proc = subprocess.run(
                move_cmd,
                env=move_env,
                capture_output=True,
                timeout=3,
            )
            if m_proc.returncode != 0:
                success = False
        return success
    except Exception:
        return False


def _is_valid_cdp_port(port) -> bool:
    return isinstance(port, int) and not isinstance(port, bool) and 1 <= port <= 65535


def _cdp_get_page_target(port: int = SPOTIFY_CDP_PORT, target_title: str | None = None) -> dict | None:
    if not _is_valid_cdp_port(port):
        return None
    try:
        with urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=2) as resp:  # nosec B310 - fixed localhost CDP endpoint
            targets = json.loads(resp.read())
        if target_title:
            for t in targets:
                if t.get("title") == target_title and t.get("webSocketDebuggerUrl"):
                    return t
        for t in targets:
            if t.get("type") == "page" and t.get("webSocketDebuggerUrl"):
                return t
        return targets[0] if targets else None
    except Exception:
        return None


def _cdp_call(
    method: str,
    params: dict | None = None,
    port: int = SPOTIFY_CDP_PORT,
    target_title: str | None = None,
    timeout: float = 4.0,
) -> dict | None:
    """Invoke a Chrome DevTools Protocol method on the headless Spotify Client over raw WebSocket."""
    target = _cdp_get_page_target(port, target_title=target_title)
    if not target or not target.get("webSocketDebuggerUrl"):
        return None
    ws_url = target["webSocketDebuggerUrl"]
    if not isinstance(ws_url, str) or any(c in ws_url for c in ("\r", "\n", " ", "\x00")):
        return None
    parsed = urllib.parse.urlparse(ws_url)
    # DOM-11: raw WebSocket target must be ws:// loopback only -- a
    # compromised/redirected /json response must not aim the raw socket
    # (with CDP payloads) at a LAN or internet host.
    if parsed.scheme != "ws" or parsed.hostname not in ("127.0.0.1", "localhost"):
        decky.logger.warning("Refusing non-loopback CDP WebSocket target")
        return None
    if parsed.username or parsed.password or parsed.fragment:
        return None
    try:
        ws_port = parsed.port or port
    except ValueError:
        return None
    if not _is_valid_cdp_port(ws_port):
        return None
    host = parsed.hostname
    path = parsed.path or "/"
    if not path.startswith("/") or "\\" in path:
        return None
    if parsed.query:
        path = f"{path}?{parsed.query}"
    sock = socket.create_connection((host, ws_port), timeout=timeout)
    try:
        key = base64.b64encode(os.urandom(16)).decode("ascii")
        handshake = (
            f"GET {path} HTTP/1.1\r\n"
            f"Host: {host}:{ws_port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n\r\n"
        )
        sock.sendall(handshake.encode("ascii"))
        buf = b""
        while b"\r\n\r\n" not in buf:
            chunk = sock.recv(4096)
            if not chunk:
                return None
            buf += chunk
        leftover = buf.split(b"\r\n\r\n", 1)[1]

        payload = json.dumps({"id": 1, "method": method, "params": params or {}}).encode("utf-8")
        mask = os.urandom(4)
        header = bytearray([0x81])
        length = len(payload)
        if length < 126:
            header.append(0x80 | length)
        elif length < 65536:
            header.append(0x80 | 126)
            header.extend(length.to_bytes(2, "big"))
        else:
            header.append(0x80 | 127)
            header.extend(length.to_bytes(8, "big"))
        header.extend(mask)
        masked = bytes(b ^ mask[i % 4] for i, b in enumerate(payload))
        sock.sendall(bytes(header) + masked)

        # Read WebSocket frames until we get JSON message with id=1
        raw = bytearray(leftover)
        msg_chunks = bytearray()
        while True:
            while len(raw) >= 2:
                b0 = raw[0]
                b1 = raw[1]
                fin = (b0 & 0x80) != 0
                opcode = b0 & 0x0F
                is_masked = (b1 & 0x80) != 0
                plen = b1 & 0x7F
                idx = 2
                if plen == 126:
                    if len(raw) < 4:
                        break
                    plen = int.from_bytes(raw[2:4], "big")
                    idx = 4
                elif plen == 127:
                    if len(raw) < 10:
                        break
                    plen = int.from_bytes(raw[2:10], "big")
                    idx = 10
                if is_masked:
                    idx += 4
                if len(raw) < idx + plen:
                    break
                frame_data = bytes(raw[idx : idx + plen])
                del raw[: idx + plen]

                # Reply to Ping (0x9) with masked Pong (0xA)
                if opcode == 0x9:
                    pong_mask = os.urandom(4)
                    pong_len = len(frame_data)
                    pong_hdr = bytearray([0x8A])
                    if pong_len < 126:
                        pong_hdr.append(0x80 | pong_len)
                    elif pong_len < 65536:
                        pong_hdr.append(0x80 | 126)
                        pong_hdr.extend(pong_len.to_bytes(2, "big"))
                    else:
                        pong_hdr.append(0x80 | 127)
                        pong_hdr.extend(pong_len.to_bytes(8, "big"))
                    pong_hdr.extend(pong_mask)
                    pong_masked = bytes(b ^ pong_mask[i % 4] for i, b in enumerate(frame_data))
                    sock.sendall(bytes(pong_hdr) + pong_masked)
                    continue

                if opcode in (0, 1, 2):
                    msg_chunks.extend(frame_data)
                    if fin:
                        full_data = bytes(msg_chunks)
                        msg_chunks.clear()
                        try:
                            msg = json.loads(full_data.decode("utf-8", errors="replace"))
                            if msg.get("id") == 1:
                                return msg.get("result")
                        except Exception as _exc:
                            decky.logger.debug(f'[engine:440] suppressed error: {_exc}')
            chunk = sock.recv(65536)
            if not chunk:
                break
            raw.extend(chunk)
    finally:
        with contextlib.suppress(Exception):
            sock.close()
    return None


def _cdp_evaluate(
    expression: str,
    port: int = SPOTIFY_CDP_PORT,
    target_title: str | None = None,
    timeout: float = 5.0,
):
    """Evaluate a JavaScript expression inside the running Official Spotify Client via CDP."""
    if isinstance(target_title, (int, float)):
        timeout = float(target_title)
        target_title = None
    res = _cdp_call(
        "Runtime.evaluate",
        {"expression": expression, "awaitPromise": True, "returnByValue": True},
        port=port,
        target_title=target_title,
        timeout=timeout,
    )
    if isinstance(res, dict) and "result" in res:
        return res["result"].get("value")
    return None


def get_spotify_client_auth_status(port: int = SPOTIFY_CDP_PORT) -> dict:
    """Inspect headless Official Spotify Client state via CDP for login and auth status."""
    expr = """
    (() => {
      try {
        const mainEl = document.querySelector('#main');
        const userProfileEl = document.querySelector('[data-testid="user-widget-link"]') ||
                              document.querySelector('[data-testid="username-element"]') ||
                              document.querySelector('button[aria-label*="Profile"]');
        const loginBtn = document.querySelector('[data-testid="login-button"]') ||
                         document.querySelector('a[href*="/login"]');
        const authUrl = loginBtn ? (loginBtn.href || window.location.href) : null;
        const loggedIn = !!(mainEl || userProfileEl) && !loginBtn;
        return {
          running: true,
          logged_in: loggedIn,
          auth_url: authUrl,
          title: document.title || ""
        };
      } catch (e) {
        return { running: true, logged_in: false, error: String(e) };
      }
    })()
    """
    try:
        val = _cdp_evaluate(expr, port=port, timeout=3.0)
        if isinstance(val, dict):
            return {
                "ok": True,
                "running": True,
                "logged_in": val.get("logged_in", False),
                "auth_url": val.get("auth_url"),
            }
    except Exception as _exc:
        decky.logger.debug(f'[engine:507] suppressed error: {_exc}')
    return {"ok": False, "running": False, "logged_in": False, "auth_url": None}


def _fetch_spotify_cdp_folder_tree(port: int = SPOTIFY_CDP_PORT) -> list[dict] | None:
    """Extract the user's complete recursive folder & playlist tree from Spotify's internal RootlistAPI via CDP."""
    return _cdp_library.cdp_fetch_folder_tree(port=port, eval_fn=_cdp_evaluate)


def _cdp_toggle_like_track(uri: str, liked: bool, port: int = SPOTIFY_CDP_PORT) -> dict:
    """Add or remove a track in Liked Songs via Official Spotify Client CDP LibraryAPI."""
    return _cdp_library.cdp_toggle_like_track(uri, liked=liked, port=port, eval_fn=_cdp_evaluate)


def _cdp_get_liked_tracks(offset: int = 0, fetch_all: bool = True, port: int = SPOTIFY_CDP_PORT) -> dict:
    """Fetch Liked Songs via Official Spotify Client CDP LibraryAPI."""
    return _cdp_library.cdp_get_liked_tracks(offset=offset, fetch_all=fetch_all, port=port, eval_fn=_cdp_evaluate)


def _cdp_get_playlist_tracks(
    playlist_id: str, offset: int = 0, fetch_all: bool = True, port: int = SPOTIFY_CDP_PORT
) -> dict:
    """Fetch playlist tracks via Official Spotify Client CDP PlaylistAPI."""
    return _cdp_library.cdp_get_playlist_tracks(
        playlist_id, offset=offset, fetch_all=fetch_all, port=port, eval_fn=_cdp_evaluate
    )


def _cdp_get_saved_episodes(offset: int = 0, port: int = SPOTIFY_CDP_PORT) -> dict:
    """Fetch Your Episodes (saved podcast episodes) via Official Spotify Client CDP."""
    return _cdp_library.cdp_get_saved_episodes(offset=offset, port=port, eval_fn=_cdp_evaluate)


def _cdp_set_playback_speed(speed: float, port: int = SPOTIFY_CDP_PORT) -> dict:
    """Set playback speed via Official Spotify Client CDP PlayerAPI.setSpeed."""
    return _cdp_player.cdp_set_playback_speed(speed, port=port, eval_fn=_cdp_evaluate)


def validate_offline_storage_path(
    path: str, allowed_roots: tuple | None = None
) -> tuple[bool, str, str]:
    """Validate an offline storage directory (DOM-03/D-07) and verify writeability.

    Only canonical (realpath) locations inside /home/deck or
    /run/media/deck are accepted; symlinks escaping into system dirs
    (/etc, /usr, /var, /root, /proc, /sys, ...) are rejected via
    resolve_allowed_user_dir. ``allowed_roots`` exists for tests only;
    production callers always use the D-07 roots.
    """
    from py_modules.core.paths import resolve_allowed_user_dir

    raw = str(path or "").strip()
    if not raw:
        return False, "", "Offline storage path cannot be empty"
    if any(ch in raw for ch in ("\x00", "\n", "\r")):
        return False, "", "Offline storage path contains invalid control characters"
    expanded = os.path.expanduser(raw)
    if not os.path.isabs(expanded):
        return False, "", "Offline storage path must be an absolute path"
    try:
        resolved_path = resolve_allowed_user_dir(
            expanded, allowed_roots=allowed_roots, must_exist=False
        )
    except ValueError as e:
        return False, "", f"Offline storage path is outside allowed directories: {e}"
    resolved = str(resolved_path)
    try:
        os.makedirs(resolved, exist_ok=True)
        # Re-check after creation: a raced symlink swap must not redirect
        # the write probe (or later downloads) outside the allowed roots.
        if str(resolve_allowed_user_dir(resolved, allowed_roots=allowed_roots)) != resolved:
            return False, "", "Offline storage path changed during validation"
        probe_file = os.path.join(resolved, f".deckify_write_test_{os.getpid()}")
        fd = os.open(
            probe_file,
            os.O_WRONLY | os.O_CREAT | os.O_EXCL | getattr(os, "O_NOFOLLOW", 0),
            0o600,
        )
        try:
            os.write(fd, b"ok")
        finally:
            os.close(fd)
            os.remove(probe_file)
    except Exception as e:
        return False, "", f"Offline storage path is not writable: {e}"
    return True, resolved, ""


def _update_spotify_prefs_offline_path(existing_text: str, resolved_path: str) -> str:
    """Update storage.offline-path in Spotify prefs while preserving existing lines."""
    lines = existing_text.splitlines() if existing_text else []
    out_lines: list[str] = []
    seen = False
    target_line = f'storage.offline-path="{resolved_path}"'
    for line in lines:
        stripped = line.strip()
        if "=" in stripped and not stripped.startswith("#"):
            k = stripped.split("=", 1)[0].strip()
            if k == "storage.offline-path":
                out_lines.append(target_line)
                seen = True
                continue
        out_lines.append(line)
    if not seen:
        out_lines.append(target_line)
    return "\n".join(out_lines) + "\n"


def configure_offline_storage_path(
    path: str,
    runner=subprocess.run,
    config_dir: str | None = None,
    allowed_roots: tuple | None = None,
) -> dict:
    """Validate offline storage path, grant Flatpak filesystem override, and update Spotify prefs."""
    ok, resolved, err = validate_offline_storage_path(path, allowed_roots=allowed_roots)
    if not ok:
        return {"success": False, "error": err}

    cmd, env = _build_deck_command([_FLATPAK_BIN, "override", "--user", f"--filesystem={resolved}", SPOTIFY_FLATPAK_ID])
    try:
        proc = runner(cmd, env=env, capture_output=True, text=True, timeout=10)
        if getattr(proc, "returncode", 1) != 0:
            err_msg = (getattr(proc, "stderr", "") or getattr(proc, "stdout", "") or "").strip()
            return {"success": False, "error": err_msg or "flatpak override failed"}
    except Exception as e:
        return {"success": False, "error": f"Failed to apply Flatpak filesystem override: {e}"}

    target_cfg_dir = config_dir if config_dir is not None else SPOTIFY_CLIENT_CONFIG_DIR
    if target_cfg_dir and os.path.isdir(target_cfg_dir):
        prefs_file = os.path.join(target_cfg_dir, "prefs")
        try:
            existing = ""
            if os.path.isfile(prefs_file):
                with open(prefs_file, encoding="utf-8") as f:
                    existing = f.read()
            updated = _update_spotify_prefs_offline_path(existing, resolved)
            with open(prefs_file, "w", encoding="utf-8") as f:
                f.write(updated)
        except Exception as e:
            decky.logger.warning("Could not update Spotify prefs offline-path: %s", e)

    return {"success": True, "path": resolved}
