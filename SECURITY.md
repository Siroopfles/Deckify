# Security Policy

## Supported Versions

| Version / Branch | Supported |
| ---------------- | --------- |
| `main` (`v0.2-beta` / latest release) | Yes |
| Older pre-release snapshots | No |

---

## Reporting a Vulnerability

**Please do not report security vulnerabilities through public GitHub issues, discussions, or pull requests.**

Report vulnerabilities privately using GitHub Security Advisories for **`Siroopfles/Deckify`**:

- **Private Advisory Form:** [https://github.com/Siroopfles/Deckify/security/advisories/new](https://github.com/Siroopfles/Deckify/security/advisories/new)

When submitting a report, please include:

- A clear description of the vulnerability and potential impact
- Steps to reproduce or a proof-of-concept
- Affected file paths, RPC endpoints, or configuration settings
- Your SteamOS / Decky Loader / Deckify version

### Response SLA

- **Initial acknowledgment:** Within **72 hours**
- **Triage & status update:** Within **7 days**
- **Fix & coordinated disclosure:** Prioritized based on severity (`CRITICAL` / `HIGH` addressed in the next patch release)

---

## Diagnostics Zip & Log Redaction

Deckify includes built-in privacy protections for troubleshooting:

- **Rotating Logs & `RedactingFilter`:** Disk logs automatically redact `access_token`, `refresh_token`, `Authorization: Bearer ...` headers, `code_verifier`, and `spotify_client_id` before writing.
- **Anonymized Diagnostics Zip:** Exporting via **Settings → Export Diagnostics Zip** writes a `0o600`-permissioned archive to `/home/deck/Downloads/deckify-diagnostics-<timestamp>.zip` with all tokens and secrets stripped.
- **Reporter Precaution:** Never attach raw `tokens.json` or unredacted files from `~/.config/deckify/` to any issue or advisory.

---

## Security Architecture Highlights

- **OAuth / PKCE:** `oauth_server.py` binds to `127.0.0.1` by default and binds to `0.0.0.0:39281` only during active mobile QR login sessions with strict PKCE/`state` verification and automatic timeout shutdown.
- **Least Privilege:** Only the read-only controller chord listener uses `_root`; playback engines, PipeWire tools, and D-Bus workers drop privileges to `deck` (`UID 1000`) with `shell=False` and `LD_LIBRARY_PATH` stripped.
- **Path Traversal Guardrails:** Cache, lyrics, backup, and diagnostics paths are strictly validated against their resolved root directories.
