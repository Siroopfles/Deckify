---
phase: 44-tv-immersion-canvas-pocket-mode-ecosystem-integrations
verified: 2026-12-15T06:51:00Z
status: human_needed
score: 6/6 must-haves verified
covered_files:
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-01-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-01-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-02-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-02-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-03-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-03-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-04-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-04-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-05-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-05-SUMMARY.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-06-PLAN.md"
  - ".planning/phases/44-tv-immersion-canvas-pocket-mode-ecosystem-integrations/44-06-SUMMARY.md"
  - "main.py"
  - "py_modules/core/config.py"
  - "py_modules/core/logging.py"
  - "py_modules/features/backup.py"
  - "py_modules/features/flatpak_installer.py"
  - "py_modules/features/ha_emitter.py"
  - "py_modules/features/pocket_mode.py"
  - "py_modules/features/wol.py"
  - "py_modules/integrations/cdp/canvas.py"
  - "py_modules/rpc/ecosystem_mixin.py"
  - "py_modules/rpc/playback_mixin.py"
  - "scripts/cdp-tests/24-phase44-eco.mjs"
  - "src/app/overlay/DeckifyOverlay.tsx"
  - "src/app/overlay/DeckifyOverlayWrapper.tsx"
  - "src/app/overlay/PocketModeOverlay.tsx"
  - "src/core/chords.ts"
  - "src/features/onboarding/OnboardingWizardModal.tsx"
  - "src/features/playback/DevicesTab.tsx"
  - "src/features/settings/PlaybackEngineCategory.tsx"
  - "src/features/settings/SystemStorageCategory.tsx"
covered_digest: "v4:sha256:ec942d0531d5584af0c04610ce148a81eaea486c0df64123a6e44b8d9f6677c8"
requirements:
  - ECO-01
  - ECO-02
  - ECO-03
  - ECO-04
  - ECO-05
  - ECO-06
re_verification:
  previous_status: human_needed
  previous_score: 6/6
  gaps_closed: []
  gaps_remaining: []
  regressions: []
behavior_unverified: 0
overrides_applied: 0
advisory:
  - finding: "Ongecommitte wijziging in src/i18n/index.ts (await import('@decky/api') in loadLocale) breekt één microtask-timing assertie in src/i18n/i18n.test.ts"
    category: other
    reason: "Buiten Phase 44 scope (on-demand i18n loader uit Phase 45.1 / working tree diff). src/i18n/i18n.test.ts:223 verwacht 'Nummer afspelen' na twee keer Promise.resolve(), maar ontvangt 'Play Track' door de extra microtask-hop van dynamic import."
    evidence_status: "gereproduceerd standalone: 1 failed | 6 passed in src/i18n/i18n.test.ts (831ms)"
human_verification:
  - test: "Live Steam Machine read-only CDP-verificatie (24-phase44-eco)"
    expected: "scripts/steam-cdp-verify.mjs draait 24-phase44-eco zonder page errors en zonder flow-children='row'-schendingen in QAM, Appearance/HUD, Playback/Engine en System/Storage."
    why_human: "Vereist een actieve Steam Machine Gamescope / CEF-sessie."
  - test: "Live Spotify Canvas CDP-hook (ECO-02)"
    expected: "Met Canvas ingeschakeld en Eco-Mode uit spelen NowPlayingTab, TvSplitView en optioneel DeckifyOverlay de looping https:// Spotify Canvas-video af en vallen zij bij fout of Eco-Mode terug op statische albumhoes."
    why_human: "Vereist een actieve Spotify desktop-client op CDP-poort 9229 en echte trackmetadata."
  - test: "Echte OLED backlight dim/restore en crashherstel (ECO-03)"
    expected: "Pocket Mode toont een #000000 fullscreen overlay, dimt de fysieke backlight, houdt volume-/skip-chords actief, herstelt helderheid na 2000ms hold-to-unlock (Y, B+A of pointer hold), en herstelt een stale snapshot bij herstart."
    why_human: "Vereist fysieke Steam Deck OLED sysfs / brightnessctl-hardware."
  - test: "Echte LAN Wake-on-LAN en Home Assistant Webhook/MQTT (ECO-04, ECO-05)"
    expected: "Wake-on-LAN wekt een echte LAN-host en Check meldt bereikbaar; HA Webhook en MQTT 3.1.1 QoS 0 bezorgen test-/lifecycle-events bij een lokale broker/endpoint met 0o600 credentials en zonder secret-lekkage in logs."
    why_human: "Vereist een fysieke LAN-doelhost en een lokale Home Assistant / MQTT-broker."
  - test: "Echte 1-click Spotify Flatpak-installatie (ECO-06)"
    expected: "Klikken op Install in Playback & Engine of Onboarding Wizard installeert com.spotify.Client in UID 1000 deck user space met live voortgang, werkende Cancel en automatische herdetectie na voltooiing."
    why_human: "Voert een echte Flatpak-download/-installatie uit tegen Flathub op SteamOS."
audit_acknowledged:
  milestone: v0.9.0-beta.1
  at: 2026-12-15
  status: human_needed
---

# Phase 44: TV Immersion, Canvas, Pocket Mode & Ecosystem Integrations — Verificatierapport

**Doel van de fase:** Lever TV Corner Mini-HUD (`ECO-01`), opt-in Spotify Canvas looping video-artwork via CDP (`ECO-02`), OLED-vriendelijke Pocket Mode met backlight snapshot-herstel en hold-to-unlock invoerblokkering (`ECO-03`), pure-stdlib Wake-on-LAN / Steam Machine Companion-helper (`ECO-04`), opt-in lokale Webhook/MQTT event emitter voor Home Assistant (`ECO-05`), en 1-click UID 1000 `deck` Spotify Flatpak-installer met live voortgang en cancel (`ECO-06`).
**Geverifieerd:** 2026-12-15T06:51:00Z
**Status:** `human_needed`
**Herverificatie:** Ja — gecontroleerd tegen huidige codebase (`278e881`, inclusief Phase 45.1 RPC mixin-extractie naar `py_modules/rpc/ecosystem_mixin.py` en `py_modules/rpc/playback_mixin.py`)
**Score:** 6/6 must-haves geverifieerd (0 present, behavior-unverified; 5 live hardware/LAN/CDP-controles openstaand)

## Doelrealisatie

### Requirements & Observeerbare Waarheden

Alle 6 requirement-ID's uit de `PLAN`-frontmatters (`ECO-01` t/m `ECO-06`) zijn 1-op-1 aanwezig in `.planning/REQUIREMENTS.md` onder Phase 44. Er zijn geen orphaned requirements.

| # | Requirement | Status | Bewijs |
| --- | --- | --- | --- |
| 1 | **ECO-01** TV Corner Mini-HUD | ✓ VERIFIED | `src/app/overlay/DeckifyOverlay.tsx` (`displayMode?: "compact" \| "tv-corner"`, `alwaysVisible?: boolean`), `src/app/overlay/DeckifyOverlayWrapper.tsx:296-300,446,507` (leidt `tv-corner` af uit `tv_mini_hud_mode` / `tv_layout_override === "tv"` / `tvConnected`, geeft `alwaysVisible` door). `DeckifyOverlay.test.tsx`: 32 passed. |
| 2 | **ECO-02** Opt-in Spotify Canvas | ✓ VERIFIED | `py_modules/integrations/cdp/canvas.py` (pure stdlib, allowlist, Eco-Mode-gate, `evaluate_with_registry`). Gekoppeld via `py_modules/rpc/playback_mixin.py:188` (`get_track_canvas`) en `src/app/overlay/DeckifyOverlayWrapper.tsx:448` (`canvas_enabled && canvas_overlay_enabled && !ecoActive`). `test_cdp_canvas.py`, `DeckifyOverlay.test.tsx` en `TvSplitView.test.tsx`: alle groen. |
| 3 | **ECO-03** OLED Pocket Mode | ✓ VERIFIED | `py_modules/features/pocket_mode.py` (atomic `0o600` snapshot vóór dimmen, `brightnessctl`-fallback via `_build_deck_command`, `restore_if_stale()`). Startup-herstel op `main.py:410`. RPC-handlers op `py_modules/rpc/ecosystem_mixin.py:197,218`. Ongebonden `pocket_mode`-chord in `py_modules/core/config.py:99,116` en `src/core/chords.ts:76,89`. `PocketModeOverlay` gemount op `DeckifyOverlayWrapper.tsx:519`. `test_pocket_mode.py`, `PocketModeOverlay.test.tsx` (7 passed) en `chords.test.ts` (6 passed). |
| 4 | **ECO-04** Wake-on-LAN | ✓ VERIFIED | `py_modules/features/wol.py` (pure stdlib UDP magic packet + veilige TCP/ping reachability-probe zonder `shell=True`). RPC-handlers op `py_modules/rpc/ecosystem_mixin.py:238,253` (`send_wol_packet`, `check_wol_host_status`). UI in `src/features/playback/DevicesTab.tsx` en `src/features/settings/SystemStorageCategory.tsx`. `test_wol.py`, `DevicesTab.test.tsx` (11 passed) en `SettingsTab.test.tsx` (78 passed). |
| 5 | **ECO-05** Home Assistant Webhook / MQTT | ✓ VERIFIED | `py_modules/features/ha_emitter.py` (pure stdlib HTTP POST + MQTT 3.1.1 QoS 0 TCP, RFC1918-guard, `0o600` secrets). Dubbele redactie in `py_modules/features/backup.py:46-48` en `py_modules/core/logging.py:21,34`. RPC-handlers op `py_modules/rpc/ecosystem_mixin.py:263,286,295,314`. UI in `SystemStorageCategory.tsx`. `test_ha_emitter.py` en `SettingsTab.test.tsx` (78 passed). |
| 6 | **ECO-06** 1-Click Spotify Flatpak Installer | ✓ VERIFIED | `py_modules/features/flatpak_installer.py` (`_build_deck_command` met `--user`, `LD_LIBRARY_PATH` gestript, geen `sudo` of `shell=True` in code; alleen genoemd in docstring op regel 5). RPC-handlers op `py_modules/rpc/ecosystem_mixin.py:323,332,340`. UI in `PlaybackEngineCategory.tsx` en `OnboardingWizardModal.tsx`. `test_flatpak_installer.py`, `SettingsTab.test.tsx` (78 passed) en `OnboardingWizardModal.test.tsx` (7 passed). |

### Vereiste Artifacts

| Artifact | Verwacht | Status | Details |
| --- | --- | --- | --- |
| `py_modules/integrations/cdp/canvas.py` | Canvas CDP-helper + allowlist + Eco-Mode-gate | ✓ VERIFIED | Aanwezig, gekoppeld via `py_modules/rpc/playback_mixin.py:188` |
| `py_modules/features/pocket_mode.py` | Pocket Mode backlight + atomic `0o600` snapshot | ✓ VERIFIED | Aanwezig, gekoppeld via `main.py:410` en `py_modules/rpc/ecosystem_mixin.py:197,218` |
| `py_modules/features/wol.py` | Pure-stdlib WoL + TCP/ping-probe | ✓ VERIFIED | Aanwezig, gekoppeld via `py_modules/rpc/ecosystem_mixin.py:238,253` |
| `py_modules/features/ha_emitter.py` | Pure-stdlib HA Webhook & MQTT 3.1.1 QoS 0 | ✓ VERIFIED | Aanwezig, gekoppeld via `py_modules/rpc/ecosystem_mixin.py:263,286,295,314` |
| `py_modules/features/flatpak_installer.py` | UID 1000 Flatpak installer-service | ✓ VERIFIED | Aanwezig, gekoppeld via `py_modules/rpc/ecosystem_mixin.py:323,332,340` |
| `src/app/overlay/PocketModeOverlay.tsx` | Fullscreen `#000000` OLED-overlay | ✓ VERIFIED | Aanwezig, gemount in `DeckifyOverlayWrapper.tsx:519` |
| `scripts/cdp-tests/24-phase44-eco.mjs` | Read-only Phase 44 CDP-suite | ✓ VERIFIED | Aanwezig, geregistreerd in `node scripts/build-cdp-bundle.mjs --list` |

### Geautomatiseerde Verificatieresultaten

| Commando | Resultaat | Status |
| --- | --- | --- |
| `py -m pytest tests/unit/test_cdp_canvas.py tests/unit/test_pocket_mode.py tests/unit/test_wol.py tests/unit/test_ha_emitter.py tests/unit/test_flatpak_installer.py tests/contract/test_plugin_api.py tests/contract/test_chord_settings.py -q` | `142 passed, 1 warning in 5.35s` | ✓ PASS |
| `pnpm exec vitest run src/app/overlay/DeckifyOverlay.test.tsx src/app/overlay/PocketModeOverlay.test.tsx src/app/tv/TvSplitView.test.tsx src/features/playback/DevicesTab.test.tsx src/features/settings/SettingsTab.test.tsx src/features/onboarding/OnboardingWizardModal.test.tsx src/core/chords.test.ts` | `7/7 files, 151/151 tests passed` | ✓ PASS |
| `pnpm exec vitest run src/i18n/i18n.test.ts` | `1 failed, 6 passed` (microtask timing door ongecommitte `await import("@decky/api")` in `src/i18n/index.ts`) | ⚠️ ADVISORY |
| `pnpm run codegen:check` | `Contract check passed (0 drifted files).` | ✓ PASS |
| `node scripts/build-cdp-bundle.mjs --list` | Bevat `- 24-phase44-eco` | ✓ PASS |
| `flow-children="row"`-scan (11 Phase 44 UI-bestanden) | `0` schendingen | ✓ PASS |
| Debt-marker / `shell=True` / `sudo`-scan (5 Phase 44 backend-bestanden) | `0` in code (alleen docstring in `flatpak_installer.py:5`) | ✓ PASS |

### Advisory (Nieuwe Scope)

| # | Bevinding | Categorie | Waarom Advisory |
| --- | --- | --- | --- |
| 1 | `src/i18n/i18n.test.ts` faalt op regel 223 (`'Play Track'` i.p.v. `'Nummer afspelen'`) | other | Veroorzaakt door ongecommitte `await import("@decky/api")` in `src/i18n/index.ts` (buiten Phase 44-scope). De eerdere pytest import-order advisory uit de vorige verificatie is **opgelost** (`142 passed` in één proces). |

### Handmatige Verificatie Vereist

Alle 6 requirements (`ECO-01` t/m `ECO-06`) zijn geverifieerd in de codebase en gedekt door slagen van unit-/contracttests. De volgende 5 live hardware-/LAN-/CDP-controles kunnen niet offline worden uitgevoerd:

### 1. Live Steam Machine read-only CDP-verificatie (`24-phase44-eco`)
**Test:** Draai `scripts/steam-cdp-verify.mjs` tegen een actieve Steam Machine Gamescope/CEF-sessie.
**Verwacht:** `24-phase44-eco` slaagt zonder page errors en zonder `flow-children="row"`-schendingen.
**Waarom handmatig:** Vereist een live Steam Machine Gamescope / CEF-sessie.

### 2. Live Spotify Canvas CDP-hook (`ECO-02`)
**Test:** Zet Canvas aan met Eco-Mode uit tijdens actieve weergave, en zet daarna Eco-Mode aan.
**Verwacht:** Looping `https://` Spotify Canvas-video speelt af en valt bij fout of Eco-Mode netjes terug op statische albumhoes.
**Waarom handmatig:** Vereist een live Spotify desktop-client op CDP-poort `9229`.

### 3. Echte OLED backlight dim/restore & crashherstel (`ECO-03`)
**Test:** Activeer Pocket Mode, test volume-/skip-chords, houd unlock 2000ms ingedrukt, en test herstel van een stale snapshot bij herstart.
**Verwacht:** `#000000` fullscreen overlay verschijnt, backlight dimt, chords blijven werken, helderheid herstelt na 2000ms en bij crashherstel.
**Waarom handmatig:** Vereist fysieke Steam Deck OLED sysfs / `brightnessctl`-hardware.

### 4. Echte LAN Wake-on-LAN & Home Assistant Webhook/MQTT (`ECO-04`, `ECO-05`)
**Test:** Test Wake + Check tegen een echte LAN-host en Test Emit tegen een lokale HA webhook / MQTT-broker.
**Verwacht:** Host ontwaakt en meldt bereikbaar; HA Webhook en MQTT 3.1.1 QoS 0 bezorgen events met `0o600` credentials en zonder secret-lekkage in logs.
**Waarom handmatig:** Vereist een fysieke LAN-doelhost en een lokale Home Assistant / MQTT-broker.

### 5. Echte 1-click Spotify Flatpak-installatie (`ECO-06`)
**Test:** Klik op Install in Playback & Engine of Onboarding Wizard op SteamOS waar `com.spotify.Client` ontbreekt.
**Verwacht:** Installeert `com.spotify.Client` in UID 1000 `deck` user space met live voortgang, werkende Cancel en automatische herdetectie.
**Waarom handmatig:** Voert een echte Flatpak-download/-installatie uit tegen Flathub op SteamOS.

## Gaps Summary

Er zijn geen code-gaps of blockers gevonden voor Phase 44 (`ECO-01` t/m `ECO-06`). De gecombineerde pytest-suite draait nu volledig groen (`142 passed`). Status blijft `human_needed` vanwege de 5 openstaande live hardware-/LAN-/CDP-controles. Los daarvan staat er één ongecommitte microtask-timing regressie open in `src/i18n/index.ts` (buiten Phase 44-scope).

---

_Geverifieerd: 2026-12-15T06:51:00Z_
_Verifier: gsd-verifier_
