# Phase 46: Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-15
**Phase:** 46-Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit
**Areas discussed:** Sleep Timer & Backup Restore contracten, Pocket Mode unlock & gamepad-UX, rpcClient hardening scope, Repo- & Gitleaks-hygiëne

---

## Sleep Timer & Backup Restore contracten

### Vraag 1: Hoe willen we `restoreProfileBackup` (`dryRun` vs `allow_unverified`) oplossen?

| Option | Description | Selected |
|--------|-------------|----------|
| Echte `dry_run` toevoegen naast `allow_unverified` | BackupManager ondersteunt preview/diff zonder iets te schrijven; `allow_unverified` blijft expliciet en default `false` | |
| `dryRun` uit frontend verwijderen en aparte `previewProfileBackup` gebruiken | Bestaande RPC houdt alleen `(filename, mode, selectedSections, allowUnverified)` | |
| Jij beslist | Kies de kleinste veilige wijziging met dezelfde garantie dat preview nooit schrijft | ✓ |

**User's choice:** Jij beslist — kies de kleinste veilige wijziging met dezelfde garantie dat preview nooit schrijft
**Notes:** Vastgelegd onder Agent's Discretion in `46-CONTEXT.md` met harde eis dat `allow_unverified` nooit door `dryRun` wordt gevuld.

### Vraag 2: Hoe moet de Power-Off (`shutdown_on_finish`) toggle zich gedragen naast End-of-Track?

| Option | Description | Selected |
|--------|-------------|----------|
| Named-object / exacte arg-align + onafhankelijke toggles | Power-Off toggle past alleen `shutdown_on_finish` aan op actieve timer (of bewaart voorkeur als er geen timer loopt) en start nooit stiekem een 30m timer; End-of-Track blijft intact | ✓ |
| Power-Off als aparte bevestiging bij timer-start | Alleen te zetten via de start-knop / preset, niet als directe side-effect toggle | |
| Huidige 30m auto-start behouden maar End-of-Track bewaren | Toggle start alleen 30m als zowel timer én End-of-Track uit staan | |

**User's choice:** (Recommended) Named-object / exacte arg-align + onafhankelijke toggles

---

## Pocket Mode unlock & gamepad-UX

### Vraag 1: Welk unlock-mechanisme moet Pocket Mode op Steam Deck ondersteunen?

| Option | Description | Selected |
|--------|-------------|----------|
| Dual unlock: 2s touch-hold óf gamepad `L1+R1` 2s vasthouden | Via `SteamClient.Input` / existing chord listener met duidelijke voortgangsbalk en blur/pointercancel reset | ✓ |
| Alleen gamepad hold (`L1+R1` 2s) + keyboard fallback | Touchscreen blijft 100% geblokkeerd | |
| Alleen 3s touch-hold op vast doel + B-knop escape | Simpelste implementatie zonder nieuwe chord-combinatie | |

**User's choice:** (Recommended) Dual unlock: 2s touch-hold óf gamepad `L1+R1` 2s vasthouden

### Vraag 2: Hoe moet Pocket Mode reageren op suspend/resume en pointer-verlies?

| Option | Description | Selected |
|--------|-------------|----------|
| Monotone klok (`performance.now()`) + reset hold-progress bij suspend/`visibilitychange`/`blur` | Sleep/wake sprong mag een hold nooit afmaken, en `pocketModeActive` blijft aan in `anyHudVisible` | ✓ |
| Pocket Mode automatisch uitschakelen na suspend/resume | Gebruiker komt altijd terug in een ontgrendelde UI | |

**User's choice:** (Recommended) Monotone klok (`performance.now()`) + reset hold-progress bij suspend/`visibilitychange`/`blur`

---

## `rpcClient` hardening scope

| Option | Description | Selected |
|--------|-------------|----------|
| Gerichte fix in Phase 46 | Fix `startRadio`-args, redact raw RPC payloads in `console.warn`, fix `AbortSignal`-race, voeg default RPC-timeout toe, en schuif 131 `invokeOk`-migraties naar Phase 48/49 | ✓ |
| Alles nu in Phase 46 | Inclusief alle 131 `invokeOk`-bypasses omzetten naar `invokeOk()` | |

**User's choice:** (Recommended) Gerichte fix in Phase 46

---

## Repo- & Gitleaks-hygiëne

### Vraag 1: Wat doen we met het getrackte `settings.json` in de repo-root (`OPS-07`)?

| Option | Description | Selected |
|--------|-------------|----------|
| `settings.json` uit git untracken (`git rm --cached`) + toevoegen aan `.gitignore` (+ `.env.*`, `*.pem`, `*.key`) | Bestaande lokale settings blijven behouden, eventueel `settings.example.json` als documentatie | ✓ |
| `settings.json` in repo laten maar strippen naar lege defaults | Behoudt tracking maar riskeert toekomstige lokale commits | |

**User's choice:** (Recommended) `settings.json` uit git untracken (`git rm --cached`) + toevoegen aan `.gitignore` (+ `.env.*`, `*.pem`, `*.key`)

### Vraag 2: Hoe strak maken we de Gitleaks-allowlist in `.gitleaks.toml` (`OPS-07`)?

| Option | Description | Selected |
|--------|-------------|----------|
| Allowlist drastisch versmallen | Verwijder brede `^tests/` en `^\.planning/` uitzonderingen; allowlist alleen specifieke nep-testfixtures/paths of regex-waarden | ✓ |
| `^tests/` verwijderen maar `^\.planning/` behouden | Planning docs blijven uitgezonderd | |

**User's choice:** (Recommended) Allowlist drastisch versmallen

---

## Agent's Discretion
- `restoreProfileBackup`: kleinste veilige wijziging kiezen (echte `dry_run` naast `allow_unverified`, of `dryRun` uit frontend verwijderen en `previewProfileBackup` gebruiken), mits preview nooit schrijft en `allow_unverified` nooit stilzwijgend `True` wordt.

## Deferred Ideas
- Volledige migratie van de 131 `invokeOk`-bypasses (`FE-CORE-10`) → Phase 48 / Phase 49.
