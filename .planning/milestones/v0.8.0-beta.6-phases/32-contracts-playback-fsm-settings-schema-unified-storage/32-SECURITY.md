---
phase: "32"
slug: "contracts-playback-fsm-settings-schema-unified-storage"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-03"
---

# Phase 32 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| Python RPC Backend ↔ TypeScript Frontend (`rpcClient.ts`) | Serialized JSON payloads cross Decky's WebSocket/IPC bridge | Playback state, settings, library items, RPC errors |
| Build-time Contract SSOT (`py_modules/contracts/`) ↔ Generated TS/Valibot | Schema drift between backend and frontend can cause runtime mismatches | JSON Schema, TypeScript types, Valibot validators |
| Python Persistence Layer ↔ Local Filesystem (`DECKY_PLUGIN_SETTINGS_DIR`) | Power loss or crash mid-write can corrupt JSON files if `O_TRUNC` is used | `settings.json`, `tokens.json`, `.v1.bak` |
| `settings.json` ↔ `tokens.json` | OAuth tokens previously embedded in `settings.json` risk accidental export/exposure | `access_token`, `refresh_token`, `token_expires_at` |
| External Event Sources (`librespot --onevent`, Spotify Web API, Steam CDP) ↔ `PlaybackStateMachine` | Out-of-order, stale, or malformed events can cause desync or UI rubberbanding | Playback state transitions, `seq`, `device_scope` |
| Python Subsystems ↔ `deckify.db` (SQLite) & `~/.cache/deckify/` | Dynamic keys or corrupt DB files could cause SQL injection or disk exhaustion | Track stats, lyrics offsets, cached cover art / `.lrc` |
| Backend `Plugin._unload` ↔ SQLite WAL (`deckify.db`) | Uncheckpointed WAL frames risk data loss across Decky reloads | SQLite WAL frames |
| Backend Error / Deprecation Strings ↔ Steam CEF React UI | Untrusted or overly long strings in `PlaybackStatusPill` could break QAM layout | `error` / `reconnecting` status labels |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-32-01 | Tampering / Info Disclosure | `src/core/rpcClient.ts` | medium | mitigate | Valibot `v.safeParse(schema, raw)` with `RpcValidationError` in dev/Vitest and sanitized `console.warn` + passthrough in production | closed |
| T-32-02 | Repudiation / Integrity | `scripts/codegen.py`, `.husky/pre-commit` | medium | mitigate | `.husky/pre-commit` enforces `pnpm run codegen:check` whenever contracts/codegen files are staged | closed |
| T-32-03 | Tampering / DoS | `py_modules/core/atomic_io.py` | high | mitigate | `atomic_write_bytes` uses `NamedTemporaryFile(dir=parent, delete=False)`, `flush()`, `os.fsync()`, `os.chmod(0o600)`, and `os.replace()` | closed |
| T-32-04 | DoS / Info Disclosure | `py_modules/core/deprecation.py` | low | mitigate | Deduplicates warnings per `(category, key)` in memory; logs key names/replacements only (never values/tokens) | closed |
| T-32-05 | Tampering / Repudiation | `py_modules/domains/playback/fsm.py` | medium | mitigate | Enforces monotonic `seq`, source priority, `1.8s` intent window inside `threading.RLock()`, and `FsmState` literal validation | closed |
| T-32-06 | Info Disclosure | `py_modules/core/config.py`, `tokens.json` | high | mitigate | Extracts `access_token`, `refresh_token`, `token_expires_at` from `settings.json` into `tokens.json` via `atomic_write_json(..., mode=0o600)` | closed |
| T-32-07 | Tampering | `py_modules/core/config.py`, `py_modules/core/settings_rpc.py` | medium | mitigate | Clamps and validates incoming settings against `SettingsV2` `FieldMeta` bounds before persisting | closed |
| T-32-08 | Tampering | `py_modules/core/storage.py` | high | mitigate | Uses `?` parameter binding exclusively in `sqlite3` queries | closed |
| T-32-09 | Denial of Service | `py_modules/core/storage.py` | medium | mitigate | Runs `PRAGMA quick_check` on connect and quarantines corrupt DB + WAL/SHM files before reinitializing | closed |
| T-32-10 | Denial of Service | `py_modules/core/storage.py`, `py_modules/integrations/images/proxy.py` | low | mitigate | Enforces bounded LRU/TTL eviction (`DEFAULT_TOTAL_CACHE_BYTES` 500 MB / `DEFAULT_IMAGE_CACHE_BYTES` 50 MB / 30d TTL) | closed |
| T-32-11 | Tampering / Data Loss | `main.py` (`_unload`) | high | mitigate | `_unload` calls `self._storage.close()` executing `PRAGMA wal_checkpoint(TRUNCATE)` before closing SQLite | closed |
| T-32-12 | Denial of Service | `src/components/common/PlaybackStatusPill.tsx` | low | mitigate | React text escaping (no `dangerouslySetInnerHTML`), `whiteSpace: "nowrap"`, `textOverflow: "ellipsis"`, `maxWidth: 160` | closed |
| T-32-SC | Tampering | `pnpm-lock.yaml` (`valibot@1.5.0`) | high | mitigate | `valibot@1.5.0` audited in `32-RESEARCH.md` and locked in `pnpm-lock.yaml`; pure-stdlib Python otherwise | closed |

*Status: open · closed · open — below high threshold (non-blocking)*
*Severity: critical > high > medium > low — only open threats at or above workflow.security_block_on count toward threats_open*
*Disposition: mitigate (implementation required) · accept (documented risk) · transfer (third-party)*

---

## Accepted Risks Log

No accepted risks.

---

## Security Audit Trail

| Audit Date | Threats Total | Closed | Open | Run By |
|------------|---------------|--------|------|--------|
| 2026-12-03 | 13 | 13 | 0 | /gsd-secure-phase 32 (L1 verification) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-03
