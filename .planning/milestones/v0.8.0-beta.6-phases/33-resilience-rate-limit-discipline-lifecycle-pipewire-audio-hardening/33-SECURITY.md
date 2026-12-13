---
phase: "33"
slug: "resilience-rate-limit-discipline-lifecycle-pipewire-audio-hardening"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-06"
---

# Phase 33 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Frontend RPC ↔ Backend Python | Untrusted or malformed arguments and backend exceptions cross the Decky RPC bridge | RPC payloads, `RpcError` envelopes, settings, playback state |
| Backend Python ↔ Steam CDP / External HTTP | External/CDP errors and Spotify Web API / LRCLIB responses may contain connection details, rate-limit headers (`Retry-After`), or auth headers | OAuth tokens, HTTP headers, JSON payloads |
| Plugin `_main`/`_unload` ↔ OS Subprocesses | Child processes (`librespot`, `pactl`, `busctl`, `kwin_wayland`) and PID/lockfiles on disk | Process environment, PID/JSON files |
| PipeWire `pactl` output ↔ `dock.py` / `engine.py` | External sink names and stream properties parsed from `pactl` | Sink names, sink-input IDs, stream metadata |
| Backend audio control ↔ SteamOS `steamwebhelper` | Shared PipeWire audio server hosting Steam UI click sounds | PipeWire sink-input routing and volume mutations |
| React Tab Lifecycle ↔ Async RPCs | Concurrent or cancelled async RPCs resolving after tab switch or unmount | Async RPC responses, tab UI state |
| Backend Decky Events / RPCs ↔ React UI | Unvalidated or failed RPC responses and external device names rendered in CEF | Device names, playback/FSM status, toast notifications |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-33-01 | Information Disclosure | `py_modules/core/circuit_breaker.py` (`redact_secrets`, `rpc_envelope`) | high | mitigate | `redact_secrets` (`circuit_breaker.py:25`) strips `access_token`, `refresh_token`, `Authorization`, and `Bearer` tokens before logging or returning `RpcError.message` via `rpc_envelope` (`circuit_breaker.py:181`) | closed |
| T-33-02 | Denial of Service | `@rpc_safe` & `CircuitBreaker` (`steam_cdp`) | high | mitigate | `@rpc_safe` (`circuit_breaker.py:216`) catches unhandled exceptions without crashing the Decky event loop; `CircuitBreaker` (`circuit_breaker.py:42`, `"steam_cdp"` at `:160`) short-circuits failing CDP/API calls | closed |
| T-33-03 | Denial of Service | `TaskSupervisor` & `terminate_process_tree` | high | mitigate | `TaskSupervisor` (`py_modules/core/supervisor.py:91`) and `terminate_process_tree` (`py_modules/core/supervisor.py:59`) enforce bounded async shutdown and `SIGTERM`→`SIGKILL` process-group cleanup | closed |
| T-33-04 | Tampering | `py_modules/core/process.py` | high | mitigate | `strip_ld_library_path()` (`py_modules/core/decky_shim.py:16`, `py_modules/core/process.py:49`) strips `LD_LIBRARY_PATH` and runs system binaries as UID 1000 (`deck`) | closed |
| T-33-05 | Denial of Service | `cleanup_stale_runtime_files`, `quarantine_corrupt_json` | medium | mitigate | `cleanup_stale_runtime_files` (`py_modules/core/resilience.py:1139`) and `quarantine_corrupt_json` (`py_modules/core/resilience.py:1189`) quarantine corrupt JSON/lockfiles on startup instead of crashing `_main` | closed |
| T-33-06 | Denial of Service | `TokenBucketScheduler` & `_poll_playback` | high | mitigate | `TokenBucketScheduler` (`py_modules/integrations/spotify/client.py:44`) reserves burst tokens for `PRIORITY_USER` (`client.py:20`, `:122`); `_poll_playback` (`py_modules/domains/playback/polling.py:48`) pauses background polling on `Retry-After` / open `spotify_api` breaker | closed |
| T-33-07 | Tampering | `py_modules/domains/audio/engine.py` (`pactl` args) | high | mitigate | `_is_valid_sink_name` (`engine.py:64`) enforces strict allowlist `^[A-Za-z0-9._:@/+=-]+$` and rejects leading `-`; no `shell=True` anywhere in `py_modules/domains/audio/` | closed |
| T-33-08 | Denial of Service | `resolve_spotify_sink_input_ids`, `DockAudioSwitcher` | high | mitigate | `_is_denied_ui_stream` (`engine.py:74`) and `resolve_spotify_sink_input_ids` (`engine.py:192`) enforce `steamwebhelper` / `Chromium` deny-list before any sink-input routing or volume mutation | closed |
| T-33-09 | Integrity / Availability | Dynamic tabs & `coalesce.ts` | medium | mitigate | `AbortController` and `controller.signal.aborted` guards across dynamic tabs (`SearchTab.tsx`, `PlaylistsTab.tsx`, `LyricsTab.tsx`) prevent stale responses from overwriting active tab state | closed |
| T-33-10 | Denial of Service / Spoofing | `PlaybackStatusPill`, `QuickAccessMenu`, `pluginRuntime` | medium | mitigate | `v.safeParse` in `src/core/rpcClient.ts:98` (`src/contracts/validators.ts`) validates RPC payloads; `PlaybackStatusPill.tsx:84-85` clamps device names (`maxWidth: 160`, `textOverflow: "ellipsis"`); `pluginRuntime.tsx` controls toast gating | closed |
| T-33-SC | Tampering | npm/pip/cargo installs | high | mitigate | No new packages added in Phase 33 (pure-stdlib Python + existing `package.json`) | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

| Risk ID | Threat Ref | Rationale | Accepted By | Date |
|---------|------------|-----------|-------------|------|

No accepted risks.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-06 | 11 | 11 | 0 | /gsd-secure-phase 33 (L1 verified) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-06
