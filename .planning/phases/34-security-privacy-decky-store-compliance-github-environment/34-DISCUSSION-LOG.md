# Phase 34: Security, Privacy, Decky Store Compliance & GitHub Environment - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-06
**Phase:** 34-security-privacy-decky-store-compliance-github-environment
**Areas discussed:** OAuth, `_root` & Netwerkbeveiliging; Privacy, Factory Reset & Diagnostics; SAST, Pre-Commit & CI Strictness; Decky Store, Release & GitHub Governance; Structured Rotating Logs & Correlation IDs; GitHub Issue & PR Templates; Cache TTLs & Path-Traversal Guardrails

---

## OAuth, `_root` & Netwerkbeveiliging

### Q1: OAuth-callback-server (`0.0.0.0` vs `127.0.0.1`)
| Option | Description | Selected |
|--------|-------------|----------|
| Alleen `0.0.0.0` tijdens actieve QR-login met strikte timeout (Recommended) | Bindt standaard aan `127.0.0.1` voor lokale login, en opent `0.0.0.0` alleen bij QR-login met automatische sluiting na 3-5 min + PKCE/`state` validatie | ✓ |
| Altijd alleen `127.0.0.1` | Verwijder LAN/QR-callback binding volledig | |
| Behoud `0.0.0.0` voor alle OAuth-flows met auto-expiry | Zelfde gedrag als nu + timeout en path/state-validatie | |

### Q2: `_root` flag in `plugin.json`
| Option | Description | Selected |
|--------|-------------|----------|
| Behoud `_root` met strikte privilege-drop naar UID 1000 (Recommended) | Nodig voor read-only `/dev/hidraw*` controller chords; audit subprocessen in `core/process.py` zodat `librespot`, `pactl`, `pipewire` en `mpris` als `deck` (`UID 1000`) draaien | ✓ |
| Verwijder `_root` uit `plugin.json` | Draai de hele plugin als `deck` (`UID 1000`) | |

---

## Privacy, Factory Reset & Diagnostics

### Q1: Scope van 1-klik "Factory Reset / Clear All Local Data"
| Option | Description | Selected |
|--------|-------------|----------|
| Volledige schone lei met optie voor backups (Recommended) | Wist `tokens.json`, `settings.json`, `deckify.db`, `~/.cache/deckify/` en runtime-bestanden met bevestigingsmodal; `backups/` blijft optioneel of apart te wissen | ✓ |
| Alles wissen zonder uitzondering | Wist ook `backups/` direct | |
| Alleen tokens, settings & caches | Behoud luisterstatistieken (`deckify.db`) en `backups/` | |

### Q2: `uninstall.sh` gedrag met lokale gebruikersdata
| Option | Description | Selected |
|--------|-------------|----------|
| Standaard plugin + caches wissen, `--purge` voor volledige data-cleanup (Recommended) | Voorkomt dat herinstallatie settings/stats wist; `--purge` wist ook tokens, settings en `deckify.db` | ✓ |
| Altijd alle gebruikersdata wissen bij `uninstall.sh` | Verwijdert standaard ook alle settings, tokens en databases | |

### Q3: Geanonimiseerde Diagnostics Zip export
| Option | Description | Selected |
|--------|-------------|----------|
| Export naar `~/Downloads` met `0600`-permissies & manifest-overzicht (Recommended) | Bevat geredigeerde logs, gesaneerde settings, `FeatureRegistry`/FSM-status en SteamOS/PipeWire-info; toont exact pad en lijst van opgenomen bestanden in `SettingsTab` | ✓ |
| Export naar `~/Desktop` | Zelfde inhoud opgeslagen op Desktop | |
| Export naar `~/Downloads` + alleen-error-logs basismodus | Keuze tussen basis en volledig | |

---

## SAST, Pre-Commit & CI Gate Strictness

### Q1: `bandit` en `gitleaks` in `.husky/pre-commit`
| Option | Description | Selected |
|--------|-------------|----------|
| Draai lokaal op staged files indien geïnstalleerd, anders waarschuwing + CI handhaaft hard (Recommended) | Blokkeert commits lokaal indien beschikbaar, breekt geen dev-setups zonder die tools; CI blijft hard blokkeren | ✓ |
| Verplicht lokaal in Husky | Pre-commit faalt als binaries ontbreken | |
| Alleen in GitHub CI draaien | Geen lokale SAST/secret checks in Husky | |

### Q2: CI-gate strictness (`bandit`, `semgrep`, `pnpm audit`, `pip-audit`)
| Option | Description | Selected |
|--------|-------------|----------|
| Blokkeer op `HIGH`/`CRITICAL` + alle secrets (Recommended) | `gitleaks` secrets en `HIGH`/`CRITICAL` bevindingen blokkeren de PR; `MEDIUM`/`LOW` als SARIF-waarschuwingen | ✓ |
| Blokkeer op alle severity-niveaus | Elke bevinding blokkeert tenzij `# nosec`/`# nosemgrep` | |

---

## Decky Store, Release & GitHub Governance

### Q1: `release.yml`, `git-cliff` `CHANGELOG.md`, `SHA256SUMS.txt` & SLSA provenance
| Option | Description | Selected |
|--------|-------------|----------|
| Volledige release pipeline zonder auto-commit naar `main` (Recommended) | Genereert release notes + CHANGELOG via `git-cliff` voor GitHub Release, `SHA256SUMS.txt`, SLSA provenance en Decky-ZIP | |
| Volledige release pipeline + commit `CHANGELOG.md` naar repo | Zelfde artefacten, plus automatische commit van `CHANGELOG.md` naar de branch | ✓ |

### Q2: `THIRD_PARTY_LICENSES` / `NOTICE` & GitHub governance
| Option | Description | Selected |
|--------|-------------|----------|
| Geautomatiseerde licentie-generatie + drift-check in CI (Recommended) | Script genereert/controleert `THIRD_PARTY_LICENSES` & `NOTICE` voor npm (+ Rust crates in release), plus Contributor Covenant, `SECURITY.md` en `@Siroopfles` in `CODEOWNERS` | ✓ |
| Alleen aanwezigheidscheck in CI | Controleer alleen of bestanden bestaan | |

### Q3: `install.sh` upgrades & SHA-256 verificatie
| Option | Description | Selected |
|--------|-------------|----------|
| Idempotente `install.sh` + `SHA256SUMS.txt` verificatie (Recommended) | Verifieert gedownloade release-ZIP tegen `SHA256SUMS.txt`, behoudt bestaande settings/tokens/db en herstart `plugin_loader` schoon | ✓ |
| Alleen checksum-verificatie toevoegen | Minimale aanpassing zonder upgrade-logica | |

### Q4: Branch protection rulesets & `dependabot.yml`
| Option | Description | Selected |
|--------|-------------|----------|
| Ruleset met bypass voor release-bot + wekelijkse Dependabot (Recommended) | Documenteer branch protection voor `main` met release-bot bypass voor `CHANGELOG.md` commits + wekelijkse `dependabot.yml` (`npm`, `pip`, `github-actions`) | ✓ |
| Strikte ruleset zonder bypass (`CHANGELOG` via auto-PR) | `release.yml` opent aparte PR voor `CHANGELOG.md` | |

---

## Structured Rotating Logs & Correlation IDs

| Option | Description | Selected |
|--------|-------------|----------|
| Gestructureerde tekstregels met `[correlation_id]` + `RotatingFileHandler` (Recommended) | Leesbaar in `journalctl` en teksteditors (5 MB × 3 bestanden), met centrale `RedactingFilter` | ✓ |
| JSON-lines (`.jsonl`) formaat | Machine-leesbare JSON-regels per log | |

---

## GitHub Issue & PR Templates

| Option | Description | Selected |
|--------|-------------|----------|
| YAML Issue Forms + `config.yml` + 8-Invariants PR-template (Recommended) | Gestructureerde velden (Hardware: Deck LCD/OLED vs Steam Machine, SteamOS, Decky, Engine, Diagnostics Zip), security-redirect in `config.yml` en 8-Invariants/Zero-Feature-Loss checklist in PRs | ✓ |
| Markdown Issue Templates + PR-template | Vrije Markdown-templates | |

---

## Cache TTLs & Path-Traversal Guardrails

| Option | Description | Selected |
|--------|-------------|----------|
| Sta root-cache symlink naar SD-kaart toe, maar blokkeer symlinks en traversal binnenin `cache_dir` (Recommended) | Resolve `cache_root` zelf eenmalig (SD-kaart symlink blijft werken), en blokkeer daarna elke symlink of pad buiten `cache_root` via `resolve().is_relative_to()` | ✓ |
| Blokkeer alle symlinks inclusief root | Weiger ook als `~/.cache/deckify` zelf een symlink is | |
