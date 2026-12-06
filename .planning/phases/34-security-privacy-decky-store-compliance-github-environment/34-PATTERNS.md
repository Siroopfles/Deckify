# Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment - Pattern Map

**Mapped:** 2026-12-06
**Files analyzed:** 32
**Analogs found:** 18 / 32 (14 new governance/CI config/test files with no direct repo analog, guided by `34-RESEARCH.md` and `tests/unit/test_atomic_io.py`)

## File Classification

| New/Modified File | Role | Data Flow | Closest Analog | Match Quality |
|-------------------|------|-----------|----------------|---------------|
| `py_modules/integrations/spotify/oauth_server.py` | service / integration | request-response | `py_modules/integrations/spotify/oauth_server.py` (self) | exact |
| `py_modules/core/process.py` | utility | system-command | `py_modules/core/process.py` (self) | exact |
| `py_modules/domains/audio/device.py` | service | system-command | `py_modules/core/process.py` | exact |
| `py_modules/integrations/steam/system.py` | service | system-command | `py_modules/domains/audio/device.py` | exact |
| `py_modules/core/paths.py` | utility | file-I/O | `py_modules/features/backup.py` | role-match |
| `py_modules/integrations/images/proxy.py` | service / cache | file-I/O | `py_modules/features/backup.py` | exact |
| `py_modules/domains/playback/lyrics.py` | service / cache | file-I/O | `py_modules/features/backup.py` | exact |
| `py_modules/features/backup.py` | feature / service | file-I/O | `py_modules/features/backup.py` (self) | exact |
| `py_modules/core/logging.py` | utility / infrastructure | stream / file-I/O | `py_modules/core/atomic_io.py` + `py_modules/features/backup.py` | role-match |
| `py_modules/core/privacy.py` | service | file-I/O | `py_modules/core/atomic_io.py` + `py_modules/features/backup.py` | exact |
| `py_modules/core/settings_rpc.py` | controller / RPC | request-response | `py_modules/core/settings_rpc.py` (self) | exact |
| `main.py` | controller / entry | request-response | `main.py` (self) | exact |
| `src/features/settings/PrivacyDiagnosticsCard.tsx` | component | request-response | `src/features/settings/BackupManagerCard.tsx` | exact |
| `src/features/settings/SettingsTab.tsx` | component | request-response | `src/features/settings/SettingsTab.tsx` (self) | exact |
| `install.sh` | script / installer | file-I/O | `install.sh` (self) | exact |
| `uninstall.sh` | script / uninstaller | file-I/O | `uninstall.sh` (self) | exact |
| `scripts/generate_licenses.py` | script / utility | transform / file-I/O | `scripts/codegen.py` | role-match |
| `scripts/check_decky_compliance.py` | script / validator | file-I/O | `scripts/codegen.py` | role-match |
| `.husky/pre-commit` | hook | batch | `.husky/pre-commit` (self) | exact |
| `.github/workflows/ci.yml` | CI workflow | batch | `.github/workflows/ci.yml` (self) | exact |
| `.github/workflows/release.yml` | CD workflow | batch | `.github/workflows/release.yml` (self) | exact |
| `tests/test_uninstall.py` | test | unit | `tests/test_uninstall.py` (self) | exact |
| `tests/unit/test_security_hardening.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `tests/unit/test_logging_redaction.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `tests/unit/test_privacy_reset.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `tests/unit/test_diagnostics_zip.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `tests/unit/test_decky_compliance.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `tests/unit/test_license_check.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `tests/unit/test_sast_configs.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `tests/unit/test_github_env.py` | test | unit | `tests/unit/test_atomic_io.py` | role-match |
| `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `cliff.toml` | config | static | — | none |
| `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `THIRD_PARTY_LICENSES`, `docs/branch-protection.md`, `.github/CODEOWNERS`, `.github/dependabot.yml`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/*.yml` | governance / docs / templates | static | — | none |

---

## Pattern Assignments

### `py_modules/integrations/spotify/oauth_server.py` (service / integration, request-response)

**Analog:** `py_modules/integrations/spotify/oauth_server.py` (self)

**Imports & module lookup pattern** (lines 13–33):
```python
from py_modules.core.config import (
    CURRENT_SCOPES_VERSION,
    OAUTH_SERVER_PORT,
    SPOTIFY_AUTH_URL,
    SPOTIFY_SCOPES,
    _save_settings,
)
from py_modules.core.decky_shim import decky
from py_modules.core.process import _exec
from py_modules.domains.audio.device import _ensure_ssl_cert, _get_mdns_host
...
def _m(name: str, default):
    mod = sys.modules.get("main")
    return getattr(mod, name, default) if mod is not None else default
```

**Server start / bind pattern** (lines 35–55):
```python
async def start_oauth(self) -> dict:
    await self._stop_oauth_server()

    ssl_ctx, ssl_err = _m("_ensure_ssl_cert", _ensure_ssl_cert)()
    if not ssl_ctx:
        return {"ok": False, "error": f"Failed to create SSL certificate: {ssl_err}"}

    mdns_host = _get_mdns_host()
    base_url = f"https://{mdns_host}:{OAUTH_SERVER_PORT}"
    self._oauth_redirect_uri = f"{base_url}/callback"

    try:
        self._oauth_server = await asyncio.start_server(
            self._handle_oauth_connection, "0.0.0.0", OAUTH_SERVER_PORT,
            ssl=ssl_ctx,
        )
    except OSError as e:
        return {"ok": False, "error": f"Cannot start OAuth server: {e}"}

    decky.logger.info("OAuth started, landing URL: %s", base_url)
    return {"ok": True, "landing_url": base_url}
```
**Pattern to apply:** Extend `start_oauth(self, mode: str = "local")` to bind `"127.0.0.1"` by default and `"0.0.0.0"` (`# nosec B104` with rationale comment) **only** when `mode == "qr"`; schedule a 240s (`OAUTH_TIMEOUT_SECONDS`) auto-shutdown `asyncio.Task`; clear `_oauth_state`, `_pkce_verifier`, and cancel the timeout task inside `_stop_oauth_server()`.

**Constant-time PKCE `state` check** (lines 131–136):
```python
        if self._oauth_state is not None:
            req_state = qs.get("state", [""])[0]
            if not req_state or not secrets.compare_digest(req_state, self._oauth_state):
                await self._send_http_response(writer, 400, "Invalid OAuth state parameter.")
                return
            self._oauth_state = None
```

---

### `py_modules/domains/audio/device.py` & `py_modules/integrations/steam/system.py` (service, system-command)

**Analog:** `py_modules/core/process.py`

**Clean environment & `LD_LIBRARY_PATH` strip pattern** (`py_modules/core/process.py` lines 47–60):
```python
def spawn_deck_subprocess_env(extra_env: dict | None = None) -> dict[str, str]:
    """Return a clean subprocess environment for Deck user binaries with LD_LIBRARY_PATH stripped."""
    strip_ld_library_path()
    env = os.environ.copy()
    env.pop("LD_LIBRARY_PATH", None)
    env["XDG_RUNTIME_DIR"] = XDG_RUNTIME_DIR
    env["DBUS_SESSION_BUS_ADDRESS"] = DBUS_SESSION_BUS_ADDRESS
    env["PULSE_SERVER"] = PULSE_SERVER
    env["HOME"] = DECK_HOME
    if extra_env:
        for k, v in extra_env.items():
            if isinstance(k, str) and _ENV_KEY_RE.fullmatch(k) and isinstance(v, str) and "\x00" not in v:
                env[k] = v
    return env
```

**Privilege drop (`runuser -u deck`) pattern** (`py_modules/core/process.py` lines 63–83):
```python
def _build_deck_command(cmd: list[str], extra_env: dict | None = None) -> tuple[list[str], dict]:
    """Ensure user-level graphical/audio processes run as user `DECK_USER` even when Decky runs as root."""
    safe_cmd = [str(arg) for arg in cmd if isinstance(arg, str) and "\x00" not in arg]
    if not safe_cmd or len(safe_cmd) != len(cmd):
        raise ValueError("Invalid command arguments")
    safe_user = DECK_USER if _VALID_USERNAME_RE.fullmatch(DECK_USER) else "deck"

    env = spawn_deck_subprocess_env(extra_env)
    if hasattr(os, "geteuid") and os.geteuid() == 0:
        env_args = [
            f"XDG_RUNTIME_DIR={XDG_RUNTIME_DIR}",
            ...
        ]
        ...
        return ["runuser", "-u", safe_user, "--", "env", *env_args, *safe_cmd], env
    return safe_cmd, env
```

**Target callsite to harden** (`py_modules/domains/audio/device.py` lines 48–54 & 75–77):
- Pass `env=spawn_deck_subprocess_env()` (or stripped `LD_LIBRARY_PATH`) to `subprocess.run(["openssl", ...], env=..., check=False)` in `_ensure_ssl_cert()`.
- Annotate `subprocess.Popen(["systemctl", "poweroff"])` in `device.py:77` and `system.py:136` with `# nosec B603 - intentional root poweroff with fixed argv list`.

---

### `py_modules/core/paths.py`, `py_modules/integrations/images/proxy.py`, `py_modules/domains/playback/lyrics.py` (utility / cache, file-I/O)

**Analog:** `py_modules/features/backup.py`

**Existing path-traversal guard pattern** (`py_modules/features/backup.py` lines 171–181):
```python
    def _resolve_safe_backup_path(self, filename: str) -> str:
        if not isinstance(filename, str) or not BACKUP_FILENAME_RE.fullmatch(filename):
            raise ValueError("Invalid backup filename")
        target = os.path.join(self._backups_dir, filename)
        if os.path.islink(target):
            raise ValueError("Symlink backup files are not allowed")
        real_dir = os.path.realpath(self._backups_dir)
        real_target = os.path.realpath(target)
        if not real_target.startswith(real_dir + os.sep):
            raise ValueError("Backup path escapes backups directory")
        return target
```
**Pattern to apply in `py_modules/core/paths.py` and `proxy.py` (lines 100–144):** Upgrade to `Path(base_dir).resolve()` once (so `~/.cache/deckify` itself can be a symlink to an SD card), reject inner symlinks via `candidate.is_symlink()`, and verify `candidate.resolve().is_relative_to(cache_root)` before reading/writing `.bin`/`.meta`/`.lrc` files.

---

### `py_modules/core/logging.py` & `py_modules/core/privacy.py` (infrastructure / service, stream & file-I/O)

**Analogs:** `py_modules/core/atomic_io.py` + `py_modules/features/backup.py`

**Atomic `0o600` file write pattern** (`py_modules/core/atomic_io.py` lines 9–52):
```python
def atomic_write_bytes(target_path: str, payload: bytes, mode: int = 0o600) -> None:
    """Write payload bytes atomically using NamedTemporaryFile, fsync, chmod, and os.replace."""
    abs_target = os.path.abspath(target_path)
    parent = os.path.dirname(abs_target)
    if parent:
        os.makedirs(parent, exist_ok=True)
    ...
        with tempfile.NamedTemporaryFile(
            mode="wb",
            dir=parent,
            prefix=".tmp_",
            delete=False,
        ) as f:
            tmp_path = f.name
            f.write(payload)
            f.flush()
            os.fsync(f.fileno())
        try:
            os.chmod(tmp_path, mode)
        except OSError:
            pass
        os.replace(tmp_path, abs_target)
```
**Use for:** `export_diagnostics_zip()` in `py_modules/core/privacy.py` writing `/home/deck/Downloads/deckify-diagnostics-<timestamp>.zip` with `0o600` permissions.

**Secret-redacted settings copy pattern** (`py_modules/features/backup.py` lines 28–35 & 190–194):
```python
REDACTED_SETTING_KEYS = frozenset({
    "access_token",
    "refresh_token",
    "token_expires_at",
    "active_game_override_snapshot",
    "spotify_client_id",
    "spotify_folder_tree",
})
...
        clean_settings = {
            k: copy.deepcopy(v)
            for k, v in (settings or {}).items()
            if k not in REDACTED_SETTING_KEYS
        }
```
**Use for:** Sanitizing `settings.json` inside `export_diagnostics_zip()` and `RedactingFilter` in `py_modules/core/logging.py`.

---

### `py_modules/core/settings_rpc.py` & `main.py` (controller / RPC, request-response)

**Analogs:** `py_modules/core/settings_rpc.py` & `main.py` (self)

**RPC delegation pattern** (`main.py` lines 596, 867):
```python
    async def set_setting(self, key: str, value) -> dict: return await settings_rpc.set_setting(self, key, value)
    async def create_profile_backup(self) -> dict: return await settings_rpc.create_profile_backup(self)
```
**Pattern to apply:** Add `async def factory_reset(self, preserve_backups: bool = True) -> dict` and `async def export_diagnostics_zip(self) -> dict` in `main.py` delegating to `settings_rpc` / `privacy.py`.

---

### `src/features/settings/PrivacyDiagnosticsCard.tsx` & `src/features/settings/SettingsTab.tsx` (component, request-response)

**Analog:** `src/features/settings/BackupManagerCard.tsx`

**Typed `callable` RPC bindings pattern** (`src/features/settings/BackupManagerCard.tsx` lines 12–22):
```typescript
const backendCreateProfileBackup = callable<
  [],
  {
    ok: boolean;
    filename?: string;
    created_at?: string;
    size_bytes?: number;
    summary?: ProfileBackupSummary;
    error?: string;
  }
>("create_profile_backup");
```

**ConfirmModal focus-management pattern** (`src/features/settings/BackupManagerCard.tsx` lines 69–90):
```typescript
export const RestoreBackupConfirmModal: FC<RestoreBackupConfirmModalProps> = ({
  backup,
  isBusy,
  onCancel,
  onConfirm,
}) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const onCancelRef = useRef(onCancel);
  onCancelRef.current = onCancel;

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
```

**Section integration pattern** (`src/features/settings/SettingsTab.tsx` lines 2835–2836):
```tsx
      {isFeatureActive(effectiveFeatureStatuses, "backup") && (
        <BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />
      )}
```
**Pattern to apply:** Create `PrivacyDiagnosticsCard.tsx` following `BackupManagerCard.tsx` (`callable` for `factory_reset` and `export_diagnostics_zip`, focus-managed confirmation modal with `preserveBackups` toggle, and manifest/path readout for Diagnostics Zip), and mount it in `SettingsTab.tsx`.

---

### `install.sh` & `uninstall.sh` (script, file-I/O)

**Analogs:** `install.sh` & `uninstall.sh` (self)

**Tempdir + trap + root-ownership install pattern** (`install.sh` lines 30–50):
```sh
TMPDIR=$(mktemp -d)
trap 'rm -rf "$TMPDIR"' EXIT
echo "Downloading $DOWNLOAD_URL ..."
curl -fSL -o "$TMPDIR/Deckify.tar.gz" "$DOWNLOAD_URL"
...
sudo systemctl stop plugin_loader 2>/dev/null || true
sudo killall -9 librespot 2>/dev/null || true
sudo rm -rf "$INSTALL_DIR"
sudo tar -xzf "$TMPDIR/Deckify.tar.gz" -C "$PLUGIN_DIR"
sudo chown -R root:root "$INSTALL_DIR"
```
**Pattern to apply:** Download `SHA256SUMS.txt` from the release alongside `Deckify.tar.gz` and run `(cd "$TMPDIR" && sha256sum -c --ignore-missing SHA256SUMS.txt)` before stopping `plugin_loader` and extracting.

**Safe HOME validation & trap restore pattern** (`uninstall.sh` lines 17–55):
```sh
case "$HOME" in
  /*) [ "$HOME" != / ] || exit 1 ;;
  *) echo "Error: HOME must be an absolute user home directory." >&2; exit 1 ;;
esac
...
sudo systemctl stop plugin_loader
trap 'sudo systemctl start plugin_loader' 0
trap 'exit 1' HUP INT TERM
```
**Pattern to apply:** Default uninstall removes `$INSTALL_DIR` and `$HOME/.cache/deckify` (preserving `settings.json`, `tokens.json`, `deckify.db`); if `$PURGE = false` and `[ -t 0 ]` (interactive TTY only, preserving non-interactive `tests/test_uninstall.py`), prompt to purge user data; `--purge` removes all user data and caches.

---

### `scripts/generate_licenses.py` & `scripts/check_decky_compliance.py` (script, transform / validator)

**Analog:** `scripts/codegen.py`

**Repo-root CLI script pattern** (`scripts/codegen.py` lines 1–17):
```python
"""Pure-stdlib contract codegen: Python dataclasses -> JSON Schema, TS, Valibot, SETTINGS_META."""

from __future__ import annotations

import argparse
...
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
```
**Pattern to apply:** Support `--check` flag (exiting non-zero on drift or compliance failure, matching `pnpm run codegen:check`) so both scripts run cleanly in `.github/workflows/ci.yml` and unit tests.

---

### `.husky/pre-commit`, `.github/workflows/ci.yml`, `.github/workflows/release.yml` (hook & CI/CD, batch)

**Analogs:** `.husky/pre-commit`, `.github/workflows/ci.yml`, `.github/workflows/release.yml` (self)

**Conditional staged-file hook pattern** (`.husky/pre-commit` lines 1–13):
```sh
STAGED_FILES=$(git diff --cached --name-only || true)
if [ -z "$STAGED_FILES" ]; then
  exit 0
fi
HAS_CONTRACTS=$(printf '%s\n' "$STAGED_FILES" | grep -E '^(py_modules/contracts/|scripts/codegen\.py$|contracts/|src/contracts/)' || true)
```
**Pattern to apply:** Check `command -v gitleaks >/dev/null 2>&1` and `command -v bandit >/dev/null 2>&1`; run `gitleaks protect --staged` and `bandit -q -r <staged_py_files>` when installed, and print a clear warning if absent (never failing contributor setups without those binaries).

**Pinned GitHub Action SHA pattern** (`.github/workflows/ci.yml` lines 16–20 & `.github/workflows/release.yml` lines 27–29):
```yaml
      - uses: actions/checkout@v4
      - uses: pnpm/action-setup@b906affcce14559ad1aafd4ab0e942779e9f58b1 # v4
```
**Pattern to apply:** Pin all newly added actions (`gitleaks/gitleaks-action`, `github/codeql-action/upload-sarif`, `orhun/git-cliff-action`, `actions/attest-build-provenance`) by commit SHA with `# vX` comment.

---

### `tests/unit/test_*.py` & `tests/test_uninstall.py` (test, unit)

**Analogs:** `tests/unit/test_atomic_io.py` & `tests/test_uninstall.py`

**Pure-stdlib `unittest` + `tempfile` pattern** (`tests/unit/test_atomic_io.py` lines 15–38):
```python
class TestAtomicIO(unittest.TestCase):
    def test_atomic_write_json_writes_valid_json_and_cleans_tmp(self):
        with tempfile.TemporaryDirectory() as tmpdir:
            target = os.path.join(tmpdir, "nested", "settings.json")
            ...
            if os.name == "posix":
                mode = stat.S_IMODE(os.stat(target).st_mode)
                self.assertEqual(mode, 0o600)
```

---

## Shared Patterns

### Atomic `0o600` File Creation & Replacement
**Source:** `py_modules/core/atomic_io.py` (lines 9–65)
**Apply to:** `py_modules/core/privacy.py` (`export_diagnostics_zip`), `py_modules/core/config.py` (`tokens.json`, `settings.json`), `py_modules/integrations/spotify/oauth_server.py`.

### Privilege Drop (`deck` UID 1000) & `LD_LIBRARY_PATH` Stripping
**Source:** `py_modules/core/process.py` (lines 47–83)
**Apply to:** `py_modules/domains/audio/device.py` (`_ensure_ssl_cert`), and audit of all subprocess callers (`engine.py`, `dock.py`, `equalizer.py`, `spectrum.py`, `lifecycle.py`, `mpris/service.py`).

### Secret Key Redaction
**Source:** `py_modules/features/backup.py` (lines 28–35)
**Apply to:** `py_modules/core/logging.py` (`RedactingFilter`) and `py_modules/core/privacy.py` (`export_diagnostics_zip`).

### Structured Error & RPC Return Dictionary
**Source:** `py_modules/core/settings_rpc.py` & `py_modules/domains/playback/lyrics.py` (lines 40–42)
**Apply to:** `py_modules/core/privacy.py` and `py_modules/core/settings_rpc.py` (`{"ok": True, ...}` / `{"ok": False, "error": str(e)}`).

---

## No Analog Found

Files with no close existing match in the repository (planner should use `34-RESEARCH.md` specifications and standard GitHub/SAST schemas):

| File | Role | Data Flow | Reason |
|------|------|-----------|--------|
| `.gitleaks.toml`, `.bandit.yaml`, `.semgrep.yml`, `cliff.toml` | config | static | First SAST/secret/changelog configuration files in repo |
| `CONTRIBUTING.md`, `SECURITY.md`, `CODE_OF_CONDUCT.md`, `SUPPORT.md`, `THIRD_PARTY_LICENSES`, `docs/branch-protection.md` | documentation | static | New open-source governance and license notice files |
| `.github/CODEOWNERS`, `.github/dependabot.yml`, `.github/PULL_REQUEST_TEMPLATE.md`, `.github/ISSUE_TEMPLATE/*.yml` | config / template | static | First GitHub community health & issue/PR form files in repo |

---

## Metadata

**Analog search scope:** `py_modules/`, `src/features/settings/`, `scripts/`, `tests/`, `.husky/`, `.github/workflows/`, root shell scripts
**Files scanned:** 16 tracked source/config/test files inspected directly
**Pattern extraction date:** 2026-12-06
