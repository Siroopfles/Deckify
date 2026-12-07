#!/usr/bin/env bash
# 24-hour Steam Machine soak runner (TEST-02, D-12).
# Samples remote plugin_loader/Deckify RSS, open FDs, TaskSupervisor crashes,
# and SQLite cache size over SSH, then evaluates with scripts/soak_test.py.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
VSCODE_SETTINGS="${REPO_ROOT}/.vscode/settings.json"

DURATION="${DURATION:-24h}"
INTERVAL_S="${INTERVAL_S:-300}"
VERIFY_ONLY=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --duration)
      DURATION="${2:-24h}"
      shift 2
      ;;
    --interval)
      INTERVAL_S="${2:-300}"
      shift 2
      ;;
    --verify-only)
      VERIFY_ONLY=1
      shift
      ;;
    -h|--help)
      echo "Usage: $0 [--duration 24h] [--interval 300] [--verify-only]"
      exit 0
      ;;
    *)
      echo "Unknown option: $1" >&2
      exit 1
      ;;
  esac
done

parse_duration_seconds() {
  local raw="$1"
  if [[ "$raw" =~ ^([0-9]+)h$ ]]; then
    echo $(( BASH_REMATCH[1] * 3600 ))
  elif [[ "$raw" =~ ^([0-9]+)m$ ]]; then
    echo $(( BASH_REMATCH[1] * 60 ))
  elif [[ "$raw" =~ ^([0-9]+)s?$ ]]; then
    echo "${BASH_REMATCH[1]}"
  else
    echo "Invalid duration: $raw" >&2
    exit 1
  fi
}

DURATION_S="$(parse_duration_seconds "$DURATION")"

if [[ "$VERIFY_ONLY" -eq 1 ]]; then
  python3 "${SCRIPT_DIR}/soak_test.py" --check-sample
  echo "steam-soak-test.sh preflight OK (duration=${DURATION}, interval=${INTERVAL_S}s)"
  exit 0
fi

if [[ ! -f "$VSCODE_SETTINGS" ]]; then
  echo "ERROR: ${VSCODE_SETTINGS} not found; cannot resolve Steam Machine SSH target." >&2
  exit 1
fi

read -r DECK_IP DECK_USER DECK_PORT <<< "$(python3 -c '
import json, sys
with open(sys.argv[1], "r", encoding="utf-8") as f:
    cfg = json.load(f)
ip = cfg.get("deckip") or ""
user = cfg.get("deckuser") or "deck"
port = str(cfg.get("deckport") or 22)
print(ip, user, port)
' "$VSCODE_SETTINGS")"

if [[ -z "$DECK_IP" ]]; then
  echo "ERROR: deckip is empty in ${VSCODE_SETTINGS}" >&2
  exit 1
fi

SSH_OPTS=(-o BatchMode=yes -o ConnectTimeout=5 -o StrictHostKeyChecking=accept-new -p "$DECK_PORT")
TARGET="${DECK_USER}@${DECK_IP}"

TS_UTC="$(date -u +"%Y%m%dT%H%M%SZ")"
OUT_DIR="${REPO_ROOT}/artifacts/soak/${TS_UTC}"
mkdir -p "$OUT_DIR"
METRICS_JSON="${OUT_DIR}/metrics.json"
SAMPLES_NDJSON="${OUT_DIR}/samples.ndjson"
: > "$SAMPLES_NDJSON"

START_EPOCH="$(date +%s)"
END_EPOCH=$(( START_EPOCH + DURATION_S ))

echo "Starting Steam Machine soak test: target=${TARGET} duration=${DURATION} (${DURATION_S}s) interval=${INTERVAL_S}s"

while [[ "$(date +%s)" -lt "$END_EPOCH" ]]; do
  NOW_EPOCH="$(date +%s)"
  SAMPLE_LINE="$(ssh "${SSH_OPTS[@]}" "$TARGET" 'bash -s' <<'REMOTE_EOF'
set -euo pipefail
PID="$(pgrep -fi "plugin_loader|PluginLoader" | head -n1 || true)"
if [[ -z "$PID" ]]; then
  PID="$(pgrep -f "Deckify" | head -n1 || true)"
fi
if [[ -z "$PID" ]]; then
  echo '{"error":"plugin_loader_not_running","rss_kb":0,"open_fds":0,"cache_bytes":0}'
  exit 0
fi
RSS_KB="$(awk '/VmRSS:/ {print $2}' "/proc/${PID}/status" 2>/dev/null || echo 0)"
OPEN_FDS="$(ls -1 "/proc/${PID}/fd" 2>/dev/null | wc -l || echo 0)"
CACHE_BYTES="$(du -sb "${HOME}/.cache/deckify" "${HOME}/homebrew/data/deckify" 2>/dev/null | awk '{sum+=$1} END {print sum+0}')"
printf '{"rss_kb":%s,"open_fds":%s,"cache_bytes":%s}\n' "${RSS_KB:-0}" "${OPEN_FDS:-0}" "${CACHE_BYTES:-0}"
REMOTE_EOF
)"
  echo "{\"ts\":${NOW_EPOCH},\"sample\":${SAMPLE_LINE}}" >> "$SAMPLES_NDJSON"
  sleep "$INTERVAL_S"
done

CRASH_COUNT="$(ssh "${SSH_OPTS[@]}" "$TARGET" \
  'journalctl --since "24 hours ago" --no-pager 2>/dev/null | grep -c "TaskSupervisor.*unhandled\|TaskGroup.*ExceptionGroup" || true')"
CRASH_COUNT="${CRASH_COUNT:-0}"

python3 - "$SAMPLES_NDJSON" "$METRICS_JSON" "$CRASH_COUNT" <<'PY_EOF'
import json, sys
ndjson_path, out_path, crash_count = sys.argv[1], sys.argv[2], int(sys.argv[3])
samples = []
with open(ndjson_path, "r", encoding="utf-8") as f:
    for line in f:
        line = line.strip()
        if not line:
            continue
        row = json.loads(line)
        s = row.get("sample", {})
        samples.append({
            "ts": row.get("ts", 0),
            "rss_kb": s.get("rss_kb", 0),
            "open_fds": s.get("open_fds", 0),
            "cache_bytes": s.get("cache_bytes", 0),
        })
payload = {
    "warmup_samples": 1 if len(samples) > 2 else 0,
    "configured_quota_bytes": 500 * 1024 * 1024,
    "task_supervisor_crashes": crash_count,
    "samples": samples,
}
with open(out_path, "w", encoding="utf-8") as f:
    json.dump(payload, f, indent=2)
PY_EOF

python3 "${SCRIPT_DIR}/soak_test.py" --input "$METRICS_JSON"
