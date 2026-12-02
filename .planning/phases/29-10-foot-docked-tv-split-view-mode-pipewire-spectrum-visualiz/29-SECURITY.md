---
phase: "29"
slug: "10-foot-docked-tv-split-view-mode-pipewire-spectrum-visualiz"
status: verified
# threats_open = count of OPEN threats at or above workflow.security_block_on severity (the blocking gate)
threats_open: 0
asvs_level: 1
created: "2026-12-02"
---

# Phase 29 — Security

> Per-phase security contract: threat register, accepted risks, and audit trail.

---

## Trust Boundaries

| Boundary | Description | Data Crossing |
|----------|-------------|---------------|
| PipeWire Sink-Input → `parec` | Untrusted/mixed system audio streams (game audio, Steam UI `steamwebhelper`, voice chat) vs Deckify's isolated Spotify stream | Raw PCM audio frames (`s16le`), numeric sink-input IDs |
| Frontend RPC → `Plugin.set_setting` | User-supplied setting keys and values crossing Decky RPC into `settings.json` | Setting keys, strings (`tv_auto_activate_mode`, `tv_visualizer_style`), booleans |
| Spotify Metadata / Lyrics → CEF DOM | Track titles, artist names, and LRC/romanized text rendered in React JSX | Untrusted third-party track metadata and LRCLIB lyrics strings |
| Cover Art URLs → Steam CEF | External Spotify CDN URLs restricted by SteamOS Content Security Policy | Image URLs proxied to Base64 data URIs via `<DeckifyImage />` |
| Modal Lifecycle / Dock Events → `set_tv_mode_active` | Frontend TV open/exit/unmount state crossing RPC to start/stop `parec` | Boolean active flag controlling subprocess lifecycle |
| SteamOS GamepadUI `vgp_oncancel` → Modal Navigation | Controller `B` button events across nested overlays (`JamQrModal`, `TrackActionModal`, `TvSplitView`) | UI navigation / overlay dismissal events |

---

## Threat Register

| Threat ID | Category | Component | Severity | Disposition | Mitigation | Status |
|-----------|----------|-----------|----------|-------------|------------|--------|
| T-29-01 | Tampering | `py_modules/spectrum.py` (`parec` spawn) | high | mitigate | `py_modules/spectrum.py:251` validates `isinstance(sid, str) and sid.isdigit()`; lines 261–271 build command via `_build_deck_command`, strip `LD_LIBRARY_PATH`, and execute strictly via `asyncio.create_subprocess_exec` (no `shell=True`) | closed |
| T-29-02 | Information Disclosure | `py_modules/spectrum.py` (`--monitor-stream`) | high | mitigate | `py_modules/spectrum.py:247,250,283` resolves sink-input IDs exclusively via `resolve_spotify_sink_input_ids()`, which in `py_modules/engine.py:186-197` enforces the `steamwebhelper`/`Chromium` deny-list and never taps `@DEFAULT_MONITOR@` | closed |
| T-29-03 | Tampering | `main.py` (`Plugin.set_setting`) | medium | mitigate | `main.py:1008-1021` enforces strict allowlists for `tv_auto_activate_mode` (`off`, `on_open`, `live_hotplug`) and `tv_visualizer_style` (`left_bars`, `bottom_strip`, `mirrored_bars`); `main.py:990-991` coerces `tv_visualizer_enabled` and `tv_burnin_guard_enabled` via `bool(value)` | closed |
| T-29-04 | Denial of Service | `py_modules/spectrum.py` (`parec` lifecycle) | medium | mitigate | `py_modules/spectrum.py:194-208` enforces `<100ms` teardown (`terminate()` + 50ms wait, `kill()` + 40ms wait) and lines 289–292 enforce 150ms `readexactly` timeout; `main.py:294-296,748-749,1189-1194,1228-1229,2506-2507,2698-2699` stop/evaluate on `_unload`, Eco-Mode, backend switch, and playback state changes | closed |
| T-29-05 | Information Disclosure / Tampering | `src/components/TvSplitView.tsx` (cover art) | medium | mitigate | `src/components/TvSplitView.tsx:23,338,429` renders all artwork strictly via `<DeckifyImage />` CSP-safe Base64 proxy; zero raw `<img>` or `https://i.scdn.co/` tags | closed |
| T-29-06 | Tampering | `src/components/TvSplitView.tsx` (lyrics/metadata) | low | mitigate | `src/components/TvSplitView.tsx` renders all track/lyric/romanization strings as auto-escaped React JSX text nodes with zero `dangerouslySetInnerHTML` | closed |
| T-29-07 | Denial of Service | `src/components/DeckifyExpandedModal.tsx` (`set_tv_mode_active`) | medium | mitigate | `src/components/DeckifyExpandedModal.tsx:1149-1157` calls `backendSetTvModeActive(tvModeActive)` on state transitions and `backendSetTvModeActive(false)` unconditionally on unmount cleanup | closed |
| T-29-08 | Tampering | `src/components/tabs/SettingsTab.tsx` (`TvSettingsCard`) | low | mitigate | `src/components/tabs/SettingsTab.tsx:269-279,335,348,359` only emits allowlisted setting values (`off`/`on_open`/`live_hotplug`, `left_bars`/`bottom_strip`/`mirrored_bars`, booleans) validated server-side in `Plugin.set_setting` | closed |
| T-29-SC | Tampering | npm/pip/cargo installs | high | mitigate | Zero new npm or pip packages added (`package.json` / `pnpm-lock.yaml` unchanged for Phase 29); `py_modules/spectrum.py` uses pure-Python stdlib FFT only | closed |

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
| 2026-12-02 | 9 | 9 | 0 | gsd-secure-phase (ASVS L1) |

---

## Sign-Off

- [x] All threats have a disposition (mitigate / accept / transfer)
- [x] Accepted risks documented in Accepted Risks Log
- [x] `threats_open: 0` confirmed
- [x] `status: verified` set in frontmatter

**Approval:** verified 2026-12-02
