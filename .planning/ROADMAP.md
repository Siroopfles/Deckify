# Roadmap: Deckify

## Milestones

- ✅ **v0.4: Stability, Polish & Refactoring** — Phases 1-5 (shipped 2026-11-12) — [Full Archive](.planning/milestones/v0.4-ROADMAP.md)
- ✅ **v0.5: In-Game Flow & Music Discovery** — Phases 6-12 (shipped 2026-11-15) — [Full Archive](.planning/milestones/v0.5-ROADMAP.md)
- ✅ **v0.6: Audio DSP, Docked Flow & System Resilience** — Phases 13-18.1 (shipped 2026-11-18) — [Full Archive](.planning/milestones/v0.6-ROADMAP.md)
- ✅ **v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion** — Phases 19-30.1 (shipped 2026-12-03) — [Full Archive](.planning/milestones/v0.7-ROADMAP.md)
- ✅ **v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness** — Phases 31-37.4.1 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.6-ROADMAP.md)
- ✅ **v0.8.0-beta.7: CI Strict Quality Gates & PR #29 Closure** — Phase 38 (shipped 2026-12-13) — [Full Archive](.planning/milestones/v0.8.0-beta.7-ROADMAP.md)
- ✅ **v0.9.0-beta.1: UI/UX Revamp, Settings Overhaul & Next-Gen Features** — Phases 39-45.1 (shipped 2026-12-15) — [Full Archive](.planning/milestones/v0.9.0-beta.1-ROADMAP.md)
- ✅ **v0.9.0-beta.2: Audit Remediation & 1.0 Hardening** — Phases 46-50.1.1 (shipped 2026-12-29, `override_closeout`) — [Full Archive](.planning/milestones/v0.9.0-beta.2-ROADMAP.md)

## Phases

<details>
<summary>✅ v0.4: Deckify Stability, Polish & Refactoring (Phases 1-5) — SHIPPED 2026-11-12</summary>

*Archived in:* [.planning/milestones/v0.4-ROADMAP.md](.planning/milestones/v0.4-ROADMAP.md)

</details>

<details>
<summary>✅ v0.5: In-Game Flow & Music Discovery (Phases 6-12) — SHIPPED 2026-11-15</summary>

*Archived in:* [.planning/milestones/v0.5-ROADMAP.md](.planning/milestones/v0.5-ROADMAP.md)

</details>

<details>
<summary>✅ v0.6: Audio DSP, Docked Flow & System Resilience (Phases 13-18.1) — SHIPPED 2026-11-18</summary>

*Archived in:* [.planning/milestones/v0.6-ROADMAP.md](.planning/milestones/v0.6-ROADMAP.md)

</details>

<details>
<summary>✅ v0.7: Studio, Living Room TV, Offline Travel & Ultimate Immersion (Phases 19-30.1) — SHIPPED 2026-12-03</summary>

*Archived in:* [.planning/milestones/v0.7-ROADMAP.md](.planning/milestones/v0.7-ROADMAP.md)

</details>

<details>
<summary>✅ v0.8.0-beta.6: Industry Standards Modernization & Beta Readiness (Phases 31-37.4.1) — SHIPPED 2026-12-13</summary>

*Archived in:* [.planning/milestones/v0.8.0-beta.6-ROADMAP.md](.planning/milestones/v0.8.0-beta.6-ROADMAP.md)

</details>

<details>
<summary>✅ v0.8.0-beta.7: CI Strict Quality Gates & PR #29 Closure (Phase 38) — SHIPPED 2026-12-13</summary>

*Archived in:* [.planning/milestones/v0.8.0-beta.7-ROADMAP.md](.planning/milestones/v0.8.0-beta.7-ROADMAP.md)

</details>

<details>
<summary>✅ v0.9.0-beta.1: UI/UX Revamp, Settings Overhaul & Next-Gen Features (Phases 39-45.1) — SHIPPED 2026-12-15</summary>

*Archived in:* [.planning/milestones/v0.9.0-beta.1-ROADMAP.md](.planning/milestones/v0.9.0-beta.1-ROADMAP.md)

</details>

<details>
<summary>✅ v0.9.0-beta.2: Audit Remediation & 1.0 Hardening (Phases 46-50.1.1) — SHIPPED 2026-12-29</summary>

- [x] **Phase 46: Stop de Bloeding — Data-Loss, Shutdown, Loops & Release-Integriteit** (5/5 plans) — Fixed destructive RPC contract swaps, data-loss bugs, infinite loops, and lockout traps (completed 2026-12-15)
- [x] **Phase 47: Security & `_root`-Hardening** (7/7 plans, `human_needed` hardware UAT deferred) — Hardened `_root` execution, SSRF/DNS-rebinding, command/path/SQL/CSS injection, symlink protection, OAuth CSRF/XSS, and supply-chain security
- [x] **Phase 47.5: Decky Loader 4 / `@decky/ui` 5-compatibiliteit** (1/1 plan, INSERTED, hardware UAT deferred) — Bumped `@decky/ui ^5.0.4` + `@decky/api ^1.2.0` (code-complete)
- [x] **Phase 48: Contract-, Codegen- & i18n-Unificatie** (5/5 plans) — Single Source of Truth codegen, `SettingsV2` v2-only persistence, `RPC_SPECS` 1:1 parity, `useSyncExternalStore` i18n
- [x] **Phase 49: Performance, Batterijduur, SteamOS UX, Stabiliteit & God-Component Splits** (12/12 plans) — Eliminated re-render/IPC storms, fixed backend/frontend races, and split god-components
- [x] **Phase 50: Testsuite-Herbouw, CI-Gates, Docs & Site-Sync** (19/19 plans) — Removed test theater, added FakeClock/RTL/VCR suites, made CI gates blocking, and synced docs/site (completed 2026-12-27)
- [x] **Phase 50.1: Monolith Decomposition & Dead-Code Cleanup** (7/7 plans) — Decomposed backend/frontend monoliths and shrunk file-size allowlist (completed 2026-12-28)
- [x] **Phase 50.1.1: Address v0.9.0-beta.2 tech debt** (3/3 plans) — `get_locale` 15s timeout, `invokeOk` removal, boundary-cast cleanup, CDP watchdog & Nyquist promotion (completed 2026-12-28)

*Archived in:* [.planning/milestones/v0.9.0-beta.2-ROADMAP.md](.planning/milestones/v0.9.0-beta.2-ROADMAP.md)
*Audit:* [.planning/milestones/v0.9.0-beta.2-MILESTONE-AUDIT.md](.planning/milestones/v0.9.0-beta.2-MILESTONE-AUDIT.md)

</details>

## Backlog & Future Milestones

### Phase 51: Deferred `v0.9.0-beta.1` UAT & Verification Closure (8 items — carried forward)

- [ ] **Priority (Auth / `APP-05`):** Fix OAuth QR "Add Account" flow in `src/app/qam/QuickAccessMenu.tsx:358,424` (discarded `landing_url`, missing `.catch()`) and `src/app/modal/modalTabRenderer.tsx:360-372` (missing `onStartLogin` on `<OnboardingWizardModal>`).
- [ ] Execute and close `42-UAT.md`, `44-UAT.md`, `45-UAT.md`, and `39/41/42/44/45-VERIFICATION.md` (`DEF-01`..`DEF-08`) plus `v0.9.0-beta.2` known gaps (`lifecycle.py` 804L, Phase 47/47.5 hardware UAT).

### Phase 999.1: Follow-up — Phase 09 deferred UAT follow-up: Test 2 (BACKLOG)

**Goal:** Resolve the UAT checkpoint deferred during Phase 09 verification
**Source phase:** 09
**Deferred at:** 2026-11-15 during /gsd-verify-work 09 session completion
**Follow-ups:**
- [ ] Test 2: QAM UX/styling verbeteren en ooit kijken naar hoe Steamcord is gemaakt en hoe zij dit aanpakken (deferred 2026-11-15)

### Phase 999.2: Follow-up — Phase 15 deferred UAT follow-up: Test 2 (BACKLOG)

**Goal:** Resolve the UAT checkpoint deferred during Phase 15 verification
**Source phase:** 15
**Deferred at:** 2026-11-16 during /gsd-verify-work 15 session completion
**Follow-ups:**
- [ ] Test 2: Preamp handmatig custom kunnen aanpassen in SettingsTab (naast of als override op automatische negatieve preamp) (deferred 2026-11-16)
- [ ] Steam Machine EQ preset: `TV / Soundbar` preset toevoegen en/of `Deck Speakers` automatisch vervangen/verbergen wanneer er geen Steam Deck `acp5x` interne speakers aanwezig zijn (deferred 2026-11-16)
