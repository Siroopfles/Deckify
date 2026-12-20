---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
plan: 02
subsystem: network-ecosystem
tags: [wol, wake-on-lan, home-assistant, webhook, mqtt, stdlib, privacy, redaction]

requires:
  - phase: 39-ui-ux-revamp-settings-overhaul-qam-polish
    provides: "_build_deck_command helper, atomic_write_json, dual secret redaction guards"
provides:
  - "Pure-stdlib Wake-on-LAN magic packet builder/sender, host list sanitizer, and TCP/ping reachability probe (ECO-04)"
  - "Pure-stdlib Home Assistant HTTP Webhook POST and MQTT 3.1.1 QoS 0 TCP emitter with RFC1918 guard, debounce, privacy redaction, and 0o600 secret storage (ECO-05)"
  - "Dual secret redaction coverage for ha_webhook_token, ha_mqtt_username, and ha_mqtt_password in backup.py and logging.py"
affects: [44-03, 44-04, 44-05, 44-06]

actuals:
  tokens: 11449
  tasks: 3
  commits: 3
plan_head_before: e995560eb33f4d50b61dd127275d5845ccb5dbbb
plan_head_after: d0dead03d4fca3699d3a7af89fde59423ba8c441

tech-stack:
  added: []
  patterns:
    - "Pure-stdlib UDP broadcast Wake-on-LAN with strict MAC/host regex validation and '--' ping delimiter"
    - "Pure-stdlib MQTT 3.1.1 QoS 0 wire framing (CONNECT/CONNACK/PUBLISH/DISCONNECT) with variable remaining-length encoding"
    - "Dedicated 0o600 ha_secrets.json outside settings.json + dual redaction in REDACTED_SETTING_KEYS and _SECRET_PATTERNS"

key-files:
  created:
    - py_modules/features/wol.py
    - py_modules/features/ha_emitter.py
    - tests/unit/test_wol.py
    - tests/unit/test_ha_emitter.py
  modified:
    - py_modules/features/backup.py
    - py_modules/core/logging.py

key-decisions:
  - "Strict MAC validation rejects mixed ':'/'-' separators and non-hex characters; host validation rejects leading '-' and '..' empty labels."
  - "MQTT 3.1.1 CONNECT sets the password flag only when username is also present (strict [MQTT-3.1.2-22] compliance)."
  - "Added '# nosec B310' on urllib.request.urlopen in ha_emitter.py because scheme (http/https), absence of userinfo, and local/RFC1918 host scope are enforced by validate_webhook_url immediately prior."

patterns-established:
  - "SSRF local/LAN allowlist via is_local_or_lan_host() gating outbound HTTP/MQTT integrations by default (allow_non_local=False)."
  - "Trailing debounce task cancellation pattern for high-frequency volume_change events."

requirements-completed:
  - ECO-04
  - ECO-05

coverage:
  - id: D1
    description: "Pure-stdlib Wake-on-LAN magic packet builder/sender, host list sanitizer, and TCP/ping reachability probe"
    requirement: "ECO-04"
    verification:
      - kind: unit
        ref: "python3 -m pytest tests/unit/test_wol.py -x"
        status: pass
    human_judgment: false
  - id: D2
    description: "Pure-stdlib Home Assistant HTTP Webhook POST & MQTT 3.1.1 QoS 0 TCP emitter with RFC1918 guard, debounce, privacy redaction, and 0o600 secret storage"
    requirement: "ECO-05"
    verification:
      - kind: unit
        ref: "python3 -m pytest tests/unit/test_ha_emitter.py -x"
        status: pass
    human_judgment: false
  - id: D3
    description: "Dual secret redaction guards updated for ha_webhook_token, ha_mqtt_username, ha_mqtt_password, and password key-value fields"
    requirement: "ECO-05"
    verification:
      - kind: unit
        ref: "python3 -m pytest tests/unit/test_ha_emitter.py tests/unit/test_backup.py tests/unit/test_privacy_reset.py tests/unit/test_logging_redaction.py -x"
        status: pass
    human_judgment: false

duration: 7min
completed: 2026-12-14
status: complete
---

# Phase 44 Plan 02: Wake-on-LAN & Home Assistant Webhook/MQTT Emitter Summary

**Pure-stdlib Wake-on-LAN UDP magic packet sender/reachability probe (ECO-04) and local Home Assistant HTTP Webhook + MQTT 3.1.1 QoS 0 emitter with RFC1918 SSRF guard, 0o600 secret storage, and dual redaction (ECO-05)**

## Performance

- **Duration:** ~7 min
- **Started:** 2026-12-14T11:57:27Z
- **Completed:** 2026-12-14T12:04:24Z
- **Tasks:** 3
- **Files modified:** 6 (4 created, 2 modified)

## Accomplishments
- Implemented `py_modules/features/wol.py` with strict MAC/host/IPv4/port validation, 102-byte UDP broadcast magic packet builder/sender, host list normalization capped at `MAX_WOL_HOSTS = 16`, TCP connect probe, and `LD_LIBRARY_PATH`-stripped `ping` fallback via `_build_deck_command(["ping", "-c", "1", "-W", "1", "--", validated_host])` (`shell=False`).
- Implemented `py_modules/features/ha_emitter.py` using pure Python stdlib (`socket`, `struct`, `urllib.request`, `ipaddress`, `asyncio`) with localhost/RFC1918/`.local`/link-local default scoping (`allow_non_local=False`), `0o600` atomic credential storage in `ha_secrets.json`, MQTT 3.1.1 QoS 0 `CONNECT`/`CONNACK`/`PUBLISH`/`DISCONNECT` packet framing, `ha_enabled=False` default no-op, `ha_privacy_redact` metadata stripping, and 400ms trailing debounce on `volume_change`.
- Registered `ha_webhook_token`, `ha_mqtt_username`, and `ha_mqtt_password` in `REDACTED_SETTING_KEYS` (`py_modules/features/backup.py`) and updated `_SECRET_PATTERNS` (`py_modules/core/logging.py`) to redact those keys plus `password` in key-value/JSON logs and query params.
- Added comprehensive offline unit tests in `tests/unit/test_wol.py` (24 tests) and `tests/unit/test_ha_emitter.py` (26 tests including a loopback TCP mock MQTT broker).

## Task Commits

Each task was committed atomically (pre-commit hook ran gitleaks, bandit, and full pytest suite on each commit):

1. **Task 1: Create pure-stdlib Wake-on-LAN sender and reachability probe (ECO-04)** - `02ddafd` (feat)
2. **Task 2: Create pure-stdlib Home Assistant HTTP Webhook & MQTT 3.1.1 QoS 0 emitter (ECO-05)** - `f5a6695` (feat)
3. **Task 3: Register Home Assistant secret keys in dual redaction guards (ECO-05)** - `d0dead0` (fix)

## Files Created/Modified
- `py_modules/features/wol.py` - Wake-on-LAN magic packet builder/sender, host list sanitizer, and TCP/ping reachability probe
- `py_modules/features/ha_emitter.py` - Pure-stdlib Home Assistant HTTP Webhook & MQTT 3.1.1 QoS 0 emitter and `0o600` secret manager
- `py_modules/features/backup.py` - Added `ha_webhook_token`, `ha_mqtt_username`, and `ha_mqtt_password` to `REDACTED_SETTING_KEYS`
- `py_modules/core/logging.py` - Added `ha_webhook_token`, `ha_mqtt_username`, `ha_mqtt_password`, and `password` to `_SECRET_PATTERNS`
- `tests/unit/test_wol.py` - 24 unit tests for ECO-04
- `tests/unit/test_ha_emitter.py` - 26 unit tests for ECO-05 and dual redaction guards

## Decisions Made
- Disallowed mixed `:` and `-` separators in `validate_mac` and empty `..` labels in `validate_ipv4_or_host` for strict validation hygiene.
- Followed MQTT 3.1.1 `[MQTT-3.1.2-22]` by setting the password flag only when username is also non-empty.
- Annotated `urllib.request.urlopen` with `# nosec B310` because `validate_webhook_url` enforces `http`/`https`, rejects embedded credentials, and checks local/RFC1918 scope immediately before the call.

## Deviations from Plan

### Minor Organization / Auto-fixed Issues

**1. [Rule 1 - Bug / Static Analysis] Added `# nosec B310` annotation for Bandit pre-commit hook**
- **Found during:** Task 2 commit
- **Issue:** Bandit pre-commit hook flagged `B310` on `urllib.request.urlopen` because `# noqa: S310` is Ruff syntax rather than Bandit syntax.
- **Fix:** Replaced `# noqa: S310` with `# nosec B310 - scheme/host validated by validate_webhook_url`.
- **Files modified:** `py_modules/features/ha_emitter.py`
- **Verification:** Bandit and full pytest suite passed during Task 2 commit (`f5a6695`).

**2. [Commit Scoping Note] Redaction assertion test landed in Task 2 commit**
- `test_ha_secrets_registered_in_dual_redaction_guards` was written inside `tests/unit/test_ha_emitter.py` and committed with Task 2 (`f5a6695`) while the corresponding `backup.py` and `logging.py` edits were committed separately in Task 3 (`d0dead0`). All tests pass across the full suite.

## Issues Encountered
- Pre-commit hook runs gitleaks, bandit, and the full pytest suite (~1184 tests) per commit (~1m45s each); all three commits passed cleanly.

## Self-Check: PASSED
- Created files verified: `py_modules/features/wol.py`, `py_modules/features/ha_emitter.py`, `tests/unit/test_wol.py`, `tests/unit/test_ha_emitter.py`
- Commits verified on `HEAD`: `02ddafd`, `f5a6695`, `d0dead0`
- Targeted verification results:
  - `python3 -m pytest tests/unit/test_wol.py -x` -> `24 passed`
  - `python3 -m pytest tests/unit/test_ha_emitter.py tests/unit/test_backup.py tests/unit/test_privacy_reset.py tests/unit/test_logging_redaction.py -x` -> `46 passed`
  - Pre-commit full suite on final commit (`d0dead0`) -> `1184 passed, 6 skipped, 133 subtests passed`

## Next Phase Readiness
- `wol.py` and `ha_emitter.py` are ready to be wired into `SettingsV2`, `RPC_SPECS`, `main.py`, `DevicesTab`, and `SettingsTab` in subsequent Phase 44 plans.
- No external PyPI packages were introduced.

---
*Phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations*
*Completed: 2026-12-14*
