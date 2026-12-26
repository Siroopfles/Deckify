#!/usr/bin/env bash
# Blocking Steam Machine smoke entrypoint for Phase 50 (D-12, P46-FU-03).
# Wraps scripts/steam-machine-test.sh and enforces the blocking feature subset:
#   1. Optional build + deploy (via steam-machine-test.sh --build)
#   2. No bin/py_modules shadow directory on target
#   3. Local vs target SHA-256 checksums for dist/index.js and main.py
#   4. plugin_loader active check
#   5. Read-only backend RPC/import smoke against /home/deck/homebrew/plugins/Deckify
#   6. journalctl -u plugin_loader + latest Decky log checked for Traceback/ERROR
#   7. PipeWire (pactl info / sink-inputs ignoring steamwebhelper/Chromium) & librespot status
#   8. Bundled CDP smoke (01-qam,50-phase50-feature-smoke) with screenshot artifact
#   9. Trap cleanup: close tunnel, restore settings.json, run --verify-only health-check
#
# Safety guarantees:
#   - SSH always uses -o BatchMode=yes -o ConnectTimeout=5 (non-interactive)
#   - Never kills steam or gamescope
#   - Never hijacks deckyLoaderAPIInit.connect(2, 'Deckify') in SharedJSContext
#   - Closes CDP session before any plugin_loader restart

set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
SETTINGS_FILE="${REPO_ROOT}/.vscode/settings.json"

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
DECK_DIR="${DECK_DIR:-/home/${DECK_USER}}"
PLUGIN_NAME="${PLUGIN_NAME:-Deckify}"

DO_BUILD=false
UTC_TS="$(date -u +%Y%m%dT%H%M%SZ)"
OUT_DIR="${REPO_ROOT}/artifacts/canary/smoke-${UTC_TS}"
SUITES="01-qam,50-phase50-feature-smoke"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --build)
      DO_BUILD=true
      shift
      ;;
    --out-dir)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "--out-dir requires a path" >&2
        exit 1
      fi
      OUT_DIR="$2"
      shift 2
      ;;
    --suites)
      if [[ $# -lt 2 || -z "${2:-}" ]]; then
        echo "--suites requires a comma-separated list" >&2
        exit 1
      fi
      SUITES="$2"
      shift 2
      ;;
    --help|-h)
      echo "Usage: $0 [--build] [--out-dir <path>] [--suites <a,b>]"
      exit 0
      ;;
    *)
      echo "Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

case "$OUT_DIR" in
  /*) ;;
  *) OUT_DIR="${PWD}/${OUT_DIR}" ;;
esac

REMOTE="${DECK_USER}@${DECK_IP}"
REMOTE_PLUGIN_DIR="${DECK_DIR}/homebrew/plugins/${PLUGIN_NAME}"
REMOTE_SETTINGS_PATH="${DECK_DIR}/homebrew/settings/${PLUGIN_NAME}/settings.json"
REMOTE_LOGS_DIR="${DECK_DIR}/homebrew/logs/${PLUGIN_NAME}"
REMOTE_PLUGIN_DIR_Q=$(printf '%q' "${REMOTE_PLUGIN_DIR}")
REMOTE_LOGS_DIR_Q=$(printf '%q' "${REMOTE_LOGS_DIR}")
SSH_OPTS=(-n -p "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5)
SCP_OPTS=(-P "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5)

mkdir -p "${OUT_DIR}/screenshots" "${OUT_DIR}/logs"

TUNNEL_PID=""
RUNNER_DIR=""
SNAPSHOT_TAKEN=false
BACKUP_FILE="${OUT_DIR}/settings.backup.json"

cleanup() {
  local exit_code=$?
  echo ""
  echo "--- Smoke Cleanup ---"
  if [[ -n "${RUNNER_DIR}" && -d "${RUNNER_DIR}" ]]; then
    rm -rf "${RUNNER_DIR}"
  fi
  if [[ -n "${TUNNEL_PID}" ]] && kill -0 "${TUNNEL_PID}" 2>/dev/null; then
    kill "${TUNNEL_PID}" 2>/dev/null || true
    wait "${TUNNEL_PID}" 2>/dev/null || true
    echo "[CLEANUP] Closed SSH CDP tunnel (PID ${TUNNEL_PID})"
  fi
  if $SNAPSHOT_TAKEN && [[ -f "${BACKUP_FILE}" ]]; then
    if scp "${SCP_OPTS[@]}" -- "${BACKUP_FILE}" "${REMOTE}:${REMOTE_SETTINGS_PATH}" 2>/dev/null; then
      echo "[CLEANUP] Restored remote settings.json"
    else
      echo "[WARN] Failed to restore remote settings.json" >&2
      exit_code=1
    fi
  fi
  bash "${SCRIPT_DIR}/steam-machine-test.sh" --verify-only >/dev/null 2>&1 || true
  echo "[ARTIFACTS] Saved to ${OUT_DIR}"
  exit "${exit_code}"
}
trap cleanup EXIT

echo "=== Deckify Phase 50 Blocking Hardware Smoke ==="
echo "Target:    ${REMOTE} (port ${DECK_PORT})"
echo "Artifacts: ${OUT_DIR}"
echo "Suites:    ${SUITES}"

# 0. Regenerate CDP bundle with Phase 50 smoke module
(cd "${REPO_ROOT}" && node scripts/build-cdp-bundle.mjs)

# 1. Offline preflight via steam-machine-test.sh --verify-only
bash "${SCRIPT_DIR}/steam-machine-test.sh" --verify-only

# 2. Snapshot remote settings.json before any changes
if scp "${SCP_OPTS[@]}" -- "${REMOTE}:${REMOTE_SETTINGS_PATH}" "${BACKUP_FILE}" 2>/dev/null; then
  SNAPSHOT_TAKEN=true
  echo "[SNAPSHOT] Saved remote settings.json"
fi

# 3. Optional build + deploy
if $DO_BUILD; then
  (cd "${REPO_ROOT}" && pnpm run build && pnpm run cdp:bundle && ./deploy.sh)
fi

# 4. Assert no shadowing bin/py_modules exists on target
if ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "test ! -d ${REMOTE_PLUGIN_DIR_Q}/bin/py_modules"; then
  echo "[PASS] No bin/py_modules shadow directory on target"
else
  echo "[FAIL] Shadow directory ${REMOTE_PLUGIN_DIR}/bin/py_modules detected!" >&2
  exit 1
fi

# 5. SHA-256 checksum comparison: dist/index.js and main.py local vs target
LOCAL_DIST_SHA=$(sha256sum "${REPO_ROOT}/dist/index.js" | awk '{print $1}')
LOCAL_MAIN_SHA=$(sha256sum "${REPO_ROOT}/main.py" | awk '{print $1}')
REMOTE_DIST_SHA=$(ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "sha256sum ${REMOTE_PLUGIN_DIR_Q}/dist/index.js" | awk '{print $1}')
REMOTE_MAIN_SHA=$(ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "sha256sum ${REMOTE_PLUGIN_DIR_Q}/main.py" | awk '{print $1}')

if [[ "${LOCAL_DIST_SHA}" != "${REMOTE_DIST_SHA}" ]]; then
  echo "[FAIL] dist/index.js SHA-256 mismatch: local=${LOCAL_DIST_SHA} remote=${REMOTE_DIST_SHA}" >&2
  exit 1
fi
if [[ "${LOCAL_MAIN_SHA}" != "${REMOTE_MAIN_SHA}" ]]; then
  echo "[FAIL] main.py SHA-256 mismatch: local=${LOCAL_MAIN_SHA} remote=${REMOTE_MAIN_SHA}" >&2
  exit 1
fi
echo "[PASS] SHA-256 match for dist/index.js and main.py"

# 6. Wait for plugin_loader active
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
  echo "[FAIL] plugin_loader is not active" >&2
  exit 1
fi
echo "[PASS] plugin_loader is active"

# 7. Read-only backend RPC/import smoke check on target
ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "cd ${REMOTE_PLUGIN_DIR_Q} && python3 -c \"import sys; sys.path.insert(0, '.'); import py_modules; print('BACKEND_IMPORT_OK')\"" \
  > "${OUT_DIR}/logs/backend-rpc-smoke.log" 2>&1
grep -q "BACKEND_IMPORT_OK" "${OUT_DIR}/logs/backend-rpc-smoke.log"
echo "[PASS] Backend RPC/import smoke passed"

# 8. Capture journalctl + latest Decky log and check for Traceback/ERROR
ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "journalctl -u plugin_loader -n 150 --no-pager" \
  > "${OUT_DIR}/logs/plugin_loader.journal.log" 2>&1 || true
ssh "${SSH_OPTS[@]}" -- "${REMOTE}" "ls -t ${REMOTE_LOGS_DIR_Q}/*.log 2>/dev/null | head -1 | xargs -r -d '\n' tail -n 200" \
  > "${OUT_DIR}/logs/deckify.latest.log" 2>&1 || true

for LOG_FILE in "${OUT_DIR}/logs/deckify.latest.log" "${OUT_DIR}/logs/plugin_loader.journal.log"; do
  if grep -E "Traceback \(most recent call last\)|\[ERROR\]|\bERROR\b" "${LOG_FILE}" >/dev/null 2>&1; then
    echo "[FAIL] Traceback/ERROR found in ${LOG_FILE}" >&2
    exit 1
  fi
done
echo "[PASS] No Traceback/ERROR in Deckify or plugin_loader logs"

# 9. PipeWire (ignoring steamwebhelper/Chromium) & librespot status
ssh "${SSH_OPTS[@]}" -- "${REMOTE}" 'XDG_RUNTIME_DIR="/run/user/$(id -u)" pactl info; echo "---SINK-INPUTS---"; XDG_RUNTIME_DIR="/run/user/$(id -u)" pactl list sink-inputs | grep -vE "steamwebhelper|Chromium" || true; echo "---LIBRESPOT---"; pgrep -a librespot || echo "librespot-idle"' \
  > "${OUT_DIR}/logs/audio-pipewire.log" 2>&1
echo "[PASS] Captured PipeWire and librespot status"

# 10. Open SSH CDP tunnel (18080 -> 127.0.0.1:8080) and run bundled CDP smoke
ssh -N -o ExitOnForwardFailure=yes -p "${DECK_PORT}" -o BatchMode=yes -o ConnectTimeout=5 \
  -L 18080:127.0.0.1:8080 -- "${REMOTE}" &
TUNNEL_PID=$!

TUNNEL_READY=false
for _ in $(seq 1 40); do
  if ! kill -0 "${TUNNEL_PID}" 2>/dev/null; then
    echo "[FAIL] SSH CDP tunnel exited prematurely" >&2
    exit 1
  fi
  if (echo >/dev/tcp/127.0.0.1/18080) 2>/dev/null; then
    TUNNEL_READY=true
    break
  fi
  sleep 0.25
done
if ! $TUNNEL_READY; then
  echo "[FAIL] Timed out waiting for SSH CDP tunnel on 127.0.0.1:18080" >&2
  exit 1
fi

RUNNER_DIR=$(mktemp -d "${REPO_ROOT}/.cdp-smoke.XXXXXX")
{
  printf 'export default (\n'
  cat "${REPO_ROOT}/scripts/steam-cdp-verify.mjs"
  printf '\n);\n'
} > "${RUNNER_DIR}/verify-bundle.mjs"

cat > "${RUNNER_DIR}/run-smoke.mjs" <<'EOF'
import fs from "node:fs";
import path from "node:path";
import { chromium } from "playwright";
import verifyFn from "./verify-bundle.mjs";

const outDir = process.argv[2];
const onlyList = (process.argv[3] || "").split(",").map((s) => s.trim()).filter(Boolean);
globalThis.__DECKIFY_CDP_FILTER__ = onlyList.length ? { only: onlyList } : {};

const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  const result = await verifyFn(page);
  fs.writeFileSync(path.join(outDir, "smoke-results.json"), JSON.stringify(result, null, 2));
  console.log((result.summaryReport || []).join("\n"));

  // Save a non-empty screenshot artifact from Steam Big Picture Mode or QAM (not the blank launcher tab)
  const shotPath = path.join(outDir, "screenshots", "qam-smoke.png");
  const failShot = Array.isArray(result.failureScreenshots) ? result.failureScreenshots[0] : null;
  if (failShot && fs.existsSync(failShot)) {
    fs.copyFileSync(failShot, shotPath);
  } else {
    const steam = await browser.browserType().connectOverCDP("http://127.0.0.1:18080").catch(() => null);
    if (steam) {
      try {
        const sPages = steam.contexts().flatMap((c) => c.pages());
        const titles = await Promise.all(sPages.map((p) => p.title().catch(() => "")));
        const qamOrBpm =
          sPages.find((_, i) => titles[i] === "Steam Big Picture Mode") ||
          sPages.find((_, i) => titles[i] === "QuickAccess_uid2") ||
          sPages[0];
        if (qamOrBpm) await qamOrBpm.screenshot({ path: shotPath }).catch(() => {});
      } finally {
        await steam.close().catch(() => {});
      }
    }
  }

  if (!result.ok || (result.pageErrors && result.pageErrors.length > 0)) {
    process.exitCode = 1;
  }
} finally {
  await browser.close();
}
EOF

set +e
(cd "${REPO_ROOT}" && node "${RUNNER_DIR}/run-smoke.mjs" "${OUT_DIR}" "${SUITES}")
SMOKE_EXIT=$?
set -e
rm -rf "${RUNNER_DIR}"

if [[ $SMOKE_EXIT -ne 0 ]]; then
  echo "[FAIL] CDP smoke failed with exit code ${SMOKE_EXIT}" >&2
  exit "$SMOKE_EXIT"
fi

echo "[PASS] Phase 50 blocking hardware smoke passed"
