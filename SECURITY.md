# Security Policy

## Supported Versions

| Version / Branch | Supported |
| ---------------- | --------- |
| `main` (`v0.8.0-beta.6` / milestone `v0.9.0-beta.2` / latest release) | Yes |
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
- **Least Privilege & `_root` Split:** `plugin.json` declares `flags: ["_root"]`, so Decky Loader runs the `main.py` backend process as `UID 0` (`_root`) to support read-only `/dev/hidraw*` / `/dev/input/event*` controller chord listeners and guarded system setup. Playback engines (`librespot`), PipeWire/PulseAudio tools (`pactl`, `pipewire`, `pw-cli`), and D-Bus/MPRIS workers drop privileges to `deck` (`UID 1000`) with `shell=False` and `LD_LIBRARY_PATH` stripped.
- **Verified Installation (`curl | sh`):** `install.sh` downloads release artifacts over HTTPS and verifies integrity against published `SHA256SUMS.txt` checksums before extracting or replacing plugin files.
- **Path Traversal Guardrails:** Cache, lyrics, backup, and diagnostics paths are strictly validated against their resolved root directories.
