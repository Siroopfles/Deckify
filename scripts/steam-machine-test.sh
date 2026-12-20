#!/usr/bin/env bash
# Non-destructive live Steam Machine canary wrapper (ENG-05, D-13, D-14, D-16)
# Snapshots remote settings.json before any changes, waits for plugin_loader active,
# opens SSH CDP tunnel, runs scripts/steam-cdp-verify.mjs, captures logs & screenshots
# to artifacts/canary/<timestamp>/, and restores settings.json in trap EXIT.

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SETTINGS_FILE="${REPO_ROOT}/.vscode/settings.json"

# Parse .vscode/settings.json if present
DECK_IP=""
DECK_PORT=""
DECK_USER=""
DECK_DIR=""
PLUGIN_NAME=""

if [[ -f "$SETTINGS_FILE" ]]; then
  DECK_IP=$(grep -o '"deckip"[[:space:]]*:[[:space:]]*"[^"]*"' "$SETTINGS_FILE" | head -1 | sed 's/.*"deckip"[[:space:]]*:[[:space:]]*"\([^"]*\)"/\1/' || true)
  DECK_PORT=$(grep -o '"deckport"[[:space:]]*:[[:space:]]*"[^"]*"' "$SETTINGS_FILE" | head -1 | sed 's/.*"deckport"[[:space:]]*:[[:space:]]*"\([^"]*\)"/\1/' || true)
  DECK_USER=$(grep -o '"deckuser"[[:space:]]*:[[:space:]]*"[^"]*"' "$SETTINGS_FILE" | head -1 | sed 's/.*"deckuser"[[:space:]]*:[[:space:]]*"\([^"]*\)"/\1/' || true)
  DECK_DIR=$(grep -o '"deckdir"[[:space:]]*:[[:space:]]*"[^"]*"' "$SETTINGS_FILE" | head -1 | sed 's/.*"deckdir"[[:space:]]*:[[:space:]]*"\([^"]*\)"/\1/' || true)
  PLUGIN_NAME=$(grep -o '"pluginname"[[:space:]]*:[[:space:]]*"[^"]*"' "$SETTINGS_FILE" | head -1 | sed 's/.*"pluginname"[[:space:]]*:[[:space:]]*"\([^"]*\)"/\1/' || true)
fi

DECK_IP="${DECK_IP:-steamdeck.local}"
DECK_PORT="${DECK_PORT:-22}"
DECK_USER="${DECK_USER:-deck}"
DECK_DIR="${DECK_DIR:-/home/deck}"
PLUGIN_NAME="${PLUGIN_NAME:-Deckify}"

DO_BUILD=false
VERIFY_ONLY=false
UTC_TS="$(date -u +%Y%m%dT%H%M%SZ)"
CANARY_DIR="${REPO_ROOT}/artifacts/canary/${UTC_TS}"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build)
      DO_BUILD=true
      shift
      ;;
    --verify-only)
      VERIFY_ONLY=true
      shift
      ;;
    --out-dir)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "--out-dir requires a path" >&2
        exit 1
      fi
      CANARY_DIR="$2"
      shift 2
      ;;
    --help|-h)
      echo "Usage: $0 [--build] [--verify-only] [--out-dir <path>]"
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

# Validate target inputs (OPS-04: no SSH/SCP option or remote injection).
validate() {
  local name="$1" value="$2" pattern="$3"
  if [[ ! "$value" =~ $pattern ]]; then
    echo "ERROR: invalid $name: '$value'" >&2
    exit 1
  fi
}
validate "deck user" "$DECK_USER" '^[A-Za-z0-9][A-Za-z0-9._-]*$'
validate "deck host" "$DECK_IP" '^[A-Za-z0-9][A-Za-z0-9._-]*$'
validate "plugin name" "$PLUGIN_NAME" '^[A-Za-z0-9][A-Za-z0-9._-]*$'
validate "deck dir" "$DECK_DIR" '^/[A-Za-z0-9._/-]+$'
validate "deck port" "$DECK_PORT" '^[0-9]+$'
if [[ "$DECK_DIR" == *"/../"* || "$DECK_DIR" == */.. ]] || (( DECK_PORT < 1 || DECK_PORT > 65535 )); then
  echo "ERROR: invalid deck dir or port" >&2
  exit 1
fi
# Resolve --out-dir to an absolute path up front: later steps cd into the
# repo root, so a relative path would silently point elsewhere (OPS-06).
case "$CANARY_DIR" in
  /*) ;;
  *) CANARY_DIR="${PWD}/${CANARY_DIR}" ;;
esac

REMOTE="${DECK_USER}@${DECK_IP}"
REMOTE_SETTINGS_PATH="${DECK_DIR}/homebrew/settings/${PLUGIN_NAME}/settings.json"
REMOTE_LOGS_DIR="${DECK_DIR}/homebrew/logs/${PLUGIN_NAME}"
SSH_OPTS=(-p "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5)
SCP_OPTS=(-P "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5)
Q_SETTINGS_PATH=$(printf '%q' "$REMOTE_SETTINGS_PATH")
Q_LOGS_DIR=$(printf '%q' "$REMOTE_LOGS_DIR")

# ── Offline preflight mode (--verify-only) ──────────────────────────────────
if $VERIFY_ONLY; then
  echo "=== Steam Machine Canary Preflight (--verify-only) ==="
  test -f "${REPO_ROOT}/scripts/steam-cdp-verify.mjs" || {
    echo "FAIL: scripts/steam-cdp-verify.mjs missing. Run: pnpm run cdp:bundle" >&2
    exit 1
  }
  grep -q "18-compat-selectors" "${REPO_ROOT}/scripts/steam-cdp-verify.mjs" || {
    echo "FAIL: 18-compat-selectors missing from scripts/steam-cdp-verify.mjs. Run: pnpm run cdp:bundle" >&2
    exit 1
  }
  grep -qE '(^|/)artifacts/' "${REPO_ROOT}/.gitignore" || {
    echo "FAIL: artifacts/ is not gitignored in .gitignore" >&2
    exit 1
  }
  if grep -q "new Function(" "${REPO_ROOT}/scripts/steam-cdp-verify.mjs"; then
    echo "FAIL: new Function() present in scripts/steam-cdp-verify.mjs (OPS-06)" >&2
    exit 1
  fi
  node --check "${REPO_ROOT}/scripts/build-cdp-bundle.mjs"
  node --check "${REPO_ROOT}/scripts/steam-cdp-verify.mjs"
  echo "[PASS] Target=${REMOTE} (port ${DECK_PORT}), bundle=scripts/steam-cdp-verify.mjs, gitignore=ok"
  exit 0
fi

mkdir -p "${CANARY_DIR}/screenshots" "${CANARY_DIR}/logs"

TUNNEL_PID=""
SNAPSHOT_TAKEN=false
BACKUP_FILE="${CANARY_DIR}/settings.backup.json"

cleanup() {
  local exit_code=$?
  echo ""
  echo "--- Canary Cleanup ---"

  if [[ -n "${TUNNEL_PID}" ]] && kill -0 "${TUNNEL_PID}" 2>/dev/null; then
    kill "${TUNNEL_PID}" 2>/dev/null || true
    wait "${TUNNEL_PID}" 2>/dev/null || true
    echo "[CLEANUP] Closed SSH CDP tunnel (PID ${TUNNEL_PID})"
  fi

  if $SNAPSHOT_TAKEN && [[ -f "${BACKUP_FILE}" ]]; then
    if scp "${SCP_OPTS[@]}" -- "${BACKUP_FILE}" "${REMOTE}:${Q_SETTINGS_PATH}" 2>/dev/null; then
      echo "[CLEANUP] Restored remote settings.json from ${BACKUP_FILE}"
    else
      echo "[WARN] Failed to restore remote settings.json from ${BACKUP_FILE}" >&2
      exit_code=1
    fi
  fi

  # Capture remote journalctl and plugin logs into artifacts/canary/<timestamp>/
  ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "journalctl -u plugin_loader -n 150 --no-pager" \
    > "${CANARY_DIR}/logs/plugin_loader.journal.log" 2>&1 || true
  scp "${SCP_OPTS[@]}" -r -- "${REMOTE}:${Q_LOGS_DIR}/." "${CANARY_DIR}/logs/" 2>/dev/null || true

  if [[ -d "${REPO_ROOT}/test-results/cdp" ]]; then
    cp -f "${REPO_ROOT}/test-results/cdp/"*.png "${CANARY_DIR}/screenshots/" 2>/dev/null || true
  fi

  echo "[ARTIFACTS] Saved to ${CANARY_DIR}"
  exit "${exit_code}"
}
trap cleanup EXIT

echo "=== Deckify Live Steam Machine Canary ==="
echo "Target:    ${REMOTE} (port ${DECK_PORT})"
echo "Artifacts: ${CANARY_DIR}"

# ── 1. Snapshot remote settings.json before any changes ─────────────────────
if scp "${SCP_OPTS[@]}" -- "${REMOTE}:${Q_SETTINGS_PATH}" "${BACKUP_FILE}" 2>/dev/null; then
  SNAPSHOT_TAKEN=true
  echo "[SNAPSHOT] Saved remote settings.json -> ${BACKUP_FILE}"
else
  echo "[SNAPSHOT] No remote settings.json found (skipping restore)"
fi

# ── 2. Optional build & deploy ──────────────────────────────────────────────
if $DO_BUILD; then
  echo "--- Building & Deploying ---"
  (cd "${REPO_ROOT}" && pnpm run build && pnpm run cdp:bundle && ./deploy.sh)
fi

# ── 3. Wait for plugin_loader active BEFORE opening CDP tunnel ──────────────
echo "--- Waiting for plugin_loader active (timeout 20s) ---"
PLUGIN_ACTIVE=false
for _ in $(seq 1 20); do
  STATUS=$(ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "systemctl is-active plugin_loader" 2>/dev/null || true)
  if [[ "${STATUS}" == "active" ]]; then
    PLUGIN_ACTIVE=true
    break
  fi
  sleep 1
done

if ! $PLUGIN_ACTIVE; then
  echo "FAIL: plugin_loader did not become active within 20s" >&2
  exit 1
fi
echo "[PASS] plugin_loader is active"

# ── 4. Open SSH CDP tunnel (18080 -> 127.0.0.1:8080) ────────────────────────
ssh -N -o ExitOnForwardFailure=yes "${SSH_OPTS[@]}" -L 18080:127.0.0.1:8080 -- "${REMOTE}" &
TUNNEL_PID=$!

TUNNEL_READY=false
for _ in $(seq 1 40); do
  if ! kill -0 "${TUNNEL_PID}" 2>/dev/null; then
    echo "FAIL: SSH CDP tunnel exited prematurely" >&2
    exit 1
  fi
  if (echo >/dev/tcp/127.0.0.1/18080) 2>/dev/null; then
    TUNNEL_READY=true
    break
  fi
  sleep 0.25
done

if ! $TUNNEL_READY; then
  echo "FAIL: Timed out waiting for SSH CDP tunnel on 127.0.0.1:18080" >&2
  exit 1
fi
echo "[PASS] SSH CDP tunnel active on 127.0.0.1:18080"

# ── 5. Run bundled CDP verifier (scripts/steam-cdp-verify.mjs) ──────────────
echo "--- Running scripts/steam-cdp-verify.mjs ---"
# OPS-06: load the bundle as a real ES module instead of evaluating its
# source on the host. The bundle is a bare `async (page) => {...}` expression,
# so wrap it as a default export in a temp module inside the repo root
# (keeps `playwright` resolvable from the repo's node_modules).
RUNNER_DIR=$(mktemp -d "${REPO_ROOT}/.cdp-runner.XXXXXX")
{
  printf 'export default (\n'
  cat "${REPO_ROOT}/scripts/steam-cdp-verify.mjs"
  printf '\n);\n'
} > "${RUNNER_DIR}/verify-bundle.mjs"
cat > "${RUNNER_DIR}/run-cdp-verify.mjs" <<'RUNNER_EOF'
import fs from "node:fs";
import path from "node:path";
import verifyFn from "./verify-bundle.mjs";

let chromium;
try {
  ({ chromium } = await import("playwright"));
} catch (err) {
  if (err && (err.code === "ERR_MODULE_NOT_FOUND" || err.code === "MODULE_NOT_FOUND")) {
    console.error("ERROR: Local 'playwright' package is not installed in node_modules.");
    console.error("Either install it locally (e.g. pnpm add -D playwright) or run scripts/steam-cdp-verify.mjs via Playwright MCP (browser_run_code_unsafe).");
    process.exit(1);
  }
  throw err;
}
const outDir = process.argv[2];
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const result = await verifyFn(page);
  fs.writeFileSync(path.join(outDir, "results.json"), JSON.stringify(result, null, 2));
  console.log((result.summaryReport || []).join("\n"));
  if (!result.ok || (result.pageErrors && result.pageErrors.length > 0)) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
RUNNER_EOF
set +e
(cd "${REPO_ROOT}" && node "${RUNNER_DIR}/run-cdp-verify.mjs" "${CANARY_DIR}")
RUNNER_EXIT=$?
set -e
rm -rf "${RUNNER_DIR}"
if [[ $RUNNER_EXIT -ne 0 ]]; then
  echo "FAIL: CDP verification failed with exit code ${RUNNER_EXIT}" >&2
  exit "$RUNNER_EXIT"
fi

echo "[PASS] Live Steam Machine canary passed with 0 errors"
