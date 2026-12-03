# Phase 31: Foundation, Directory Layout & Monolith Decomposition - Discussion Log

> **Audit trail only.** Do not use as input to planning, research, or execution agents.
> Decisions are captured in CONTEXT.md — this log preserves the alternatives considered.

**Date:** 2026-12-03
**Phase:** 31-Foundation, Directory Layout & Monolith Decomposition
**Areas discussed:** FeatureRegistry kill-switches & UI, Import-compatibiliteit & testmigratie, Monoliet-grenzen & dead-code aanpak, Foutisolatie & ADR-formaat

---

## Todo Cross-Reference

- **Todo:** `monolith-decomposition-inventory.md` ("Monolith decomposition and dead-code inventory", `resolves_phase: 31`, score `0.6`)
- **User's choice:** Folded into Phase 31 after confirming it was specifically scoped to Phase 31 (`ARCH-02`).

---

## FeatureRegistry kill-switches & UI

| Option | Description | Selected |
|--------|-------------|----------|
| Beide: `SettingsTab` toggles + `settings.json` | Zichtbare toggles onder *Modules / Geavanceerd* in `SettingsTab` én beheerbaar via `settings.json` | ✓ |
| Alleen `settings.json` / backend-config | Onzichtbaar in de UI, puur voor debugging/stabiliteit | |
| Jij bepaalt | Agent kiest aanpak | |

| Option | Description | Selected |
|--------|-------------|----------|
| UI-elementen verbergen | Tabs/knoppen van uitgeschakelde modules verbergen | |
| Uitgeschakeld-kaart tonen | Tab blijft zichtbaar met statusmelding | |
| Jij bepaalt — passend bij SteamOS GamepadUI navigatie | Agent kiest schoonste GamepadUI focus-gedrag | ✓ |

| Option | Description | Selected |
|--------|-------------|----------|
| Direct live activeren/deactiveren | `start()`/`stop()` op `FeatureRegistry` zonder plugin-reload | ✓ |
| Pas na plugin-reload / herstart | Eenvoudiger lifecycle | |

**User's choice:** Live runtime toggles in zowel `SettingsTab` als `settings.json`, met agent-discretie voor schone GamepadUI-navigatie wanneer een module uitstaat.

---

## Import-compatibiliteit & testmigratie

| Option | Description | Selected |
|--------|-------------|----------|
| Tijdelijke re-export shims | Oude paden tijdelijk laten re-exporteren zodat 846/475 tests groen blijven, daarna opruimen | ✓ |
| Directe harde cutover | Oude paden direct verwijderen en alle tests direct aanpassen | |
| Jij bepaalt | Agent kiest veiligste route | |

| Option | Description | Selected |
|--------|-------------|----------|
| Nieuwe tests in `tests/{unit,contract,integration,e2e}/`, oude test-monolieten in Fase 37 | Gefaseerde aanpak conform `TEST-01` | ✓ |
| Bestaande testbestanden nu al fysiek verplaatsen | Directe test-migratie in Fase 31 | |

**User's choice:** Tijdelijke re-export shims voor 100% test-continuïteit; nieuwe structuur voor nieuwe tests in Fase 31 en opsplitsing van test-monolieten in Fase 37.

---

## Monoliet-grenzen & dead-code aanpak

| Option | Description | Selected |
|--------|-------------|----------|
| Ook kleinere losse modules direct verplaatsen | `eco`, `soundtrack`, `equalizer`, `dock`, `stats`, `backup`, `spectrum`, `romanize` direct naar `py_modules/{domains,integrations,features}/` | ✓ |
| Alleen 7 monolieten + nieuwe mappen | Kleinere modules later verplaatsen | |
| Jij bepaalt | Agent kiest | |

| Option | Description | Selected |
|--------|-------------|----------|
| Conservatief & geverifieerd | Alleen aantoonbaar dode code, dode branches en dubbele helpers verwijderen | ✓ |
| Agressiever opschonen | Ook oude compatibiliteitspaden direct verwijderen | |

**User's choice:** Hele backend directory layout in één keer consistent maken en dead code conservatief/geverifieerd opruimen.

---

## Foutisolatie & ADR-formaat

| Option | Description | Selected |
|--------|-------------|----------|
| Fail-open + quarantaine | Module voor sessie uitschakelen, foutstatus in `FeatureRegistry`, loggen én tonen in `SettingsTab` (optioneel 1x toast) | ✓ |
| Stille fail-open | Alleen loggen in `decky.logger` zonder UI-melding | |
| Jij bepaalt | Agent kiest balans | |

| Option | Description | Selected |
|--------|-------------|----------|
| Compact MADR-formaat | Status, Context, Beslissing, Gevolgen, Platform-Invariant | |
| Uitgebreid MADR-formaat | Inclusief Decision Drivers en volledige Pros/Cons per overwogen alternatief | ✓ |

**User's choice:** Fail-open met sessie-quarantaine en zichtbare diagnose in `SettingsTab`; uitgebreid MADR-formaat voor `docs/adr/`.

---

## the agent's Discretion

- UI-weergave bij uitgeschakelde optionele modules (tabs/widgets verbergen vs. inline status) passend bij `@decky/ui` spatial navigation.

## Deferred Ideas

None.
