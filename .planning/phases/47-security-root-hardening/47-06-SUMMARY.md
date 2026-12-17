---
phase: 47-security-root-hardening
plan: "06"
subsystem: ci-cd-scripts
tags: [security, supply-chain, github-actions, librespot, install, cdp]
requirements-completed: [OPS-04, OPS-05, OPS-06]
requirements-blocked: [OPS-03]
key-files:
  created:
    - .planning/phases/47-security-root-hardening/47-06-SUMMARY.md
  modified:
    - deploy.sh
    - install.sh
    - scripts/steam-cdp-test.ps1
    - scripts/steam-machine-test.sh
    - scripts/steam-machine-test.ps1
    - scripts/steam-cdp-verify.mjs
    - scripts/cdp-tests/21-phase41-studio.mjs
    - tests/unit/test_github_env.py
  modified-locally-not-pushed:
    - .github/workflows/release.yml
    - .github/workflows/deploy-pages.yml
    - .github/workflows/codacy.yml
    - tests/unit/test_github_skill.py
status: blocked
actuals:
  tasks: 2
  commits: 1
plan_head_before: 4e9e64f2a4682572ef0ac455464635632e2c06fb
plan_head_after: 620c9632d7a8cc88c95b7cdcb24ad8fc064e972b
executed_on_branch: muse/phase-47-verify-47-01
executed_at: 2026-12-17
---

# Phase 47 Plan 06: CI/CD pinning, release/install/deploy scripts, CDP harness — Summary (BLOCKED on task 1 push)

Task 2 is volledig uitgevoerd en gepusht (`620c9632`). Task 1 is volledig
geïmplementeerd en lokaal geverifieerd, maar de snapshot-push werd door GitHub
geweigerd: `403 Resource not accessible by integration` bij het aanmaken van de
git-tree. De Muse GitHub App heeft geen `workflows`-permissie, dus
`.github/workflows/*.yml` kan via deze connector niet worden gewijzigd. Plan
47-06 is daarom **niet complete**: OPS-03 blijft open tot Djes de
workflows-permissie aan de GitHub App geeft (of de drie workflow-bestanden
zelf commit), waarna alleen de task-1-push + docs-afronding hoeft te worden
herhaald. `tests/unit/test_github_env.py` assert al de gepinde eindstaat, dus
die tests zijn op de branch rood tot de workflow-bestanden landen — bewust,
zodat de openstaande pinning zichtbaar blijft in plaats van stil te verdwijnen.

## Tasks

1. **GitHub Actions SHA-pinning, librespot-pin + SHA-256, CNAME verwijderen,
   release-gates (D-08)** — lokaal klaar, push geblokkeerd (403, zie boven):
   - `deploy-pages.yml`/`codacy.yml`: `actions/checkout@v4` →
     `11d5960a326750d5838078e36cf38b85af677262`,
     `actions/upload-pages-artifact@v3` →
     `56afc609e74202658d3ffba0e8f6dda462b719fa`,
     `actions/deploy-pages@v4` →
     `d6db90164ac5ed86f2b6aed7e0febac5b3c0c03e`,
     `github/codeql-action/upload-sarif@v3` →
     `107d1bed955603d0450c957e04541fd3660ec063`. Alle SHA's op 2026-12-17
     geresolveerd met `git ls-remote` tegen de upstream-repo's (codeql `v3` is
     een annotated tag; de gederefereerde commit is gepind). `release.yml` en
     `ci.yml` waren al volledig op 40-char SHA's gepind.
   - `deploy-pages.yml`: hardcoded `deckify.advinn.co` CNAME verwijderd.
   - `release.yml`: librespot `v0.8.0` gepind op commit
     `d36f9f1907e8cc9d68a93f8ebc6b627b1bf7267d` (`git ls-remote
     refs/tags/v0.8.0`); de build downloadt de codeload-tarball van exact die
     commit en verifieert verplichte SHA-256
     `fc1b26c1388ef8594fa615032516d972f58009d7ddfda8a601060c39f0edf67c`
     (twee identieke downloads, zelf berekend) met `sha256sum -c -` vóór
     extractie/build, in plaats van de mutable tag-checkout.
   - `release.yml` verify-job: `pnpm run codegen:check` toegevoegd naast
     lint/typecheck/test:all; packaging hing al aan
     `needs: [verify, build-librespot, build-frontend]`.
   - Tests in `test_github_env.py` (gepusht) en `test_github_skill.py`
     (lokaal, nog niet gepusht): elke `uses:` in alle workflows `@[0-9a-f]{40}`,
     geen `deckify.advinn.co`/CNAME, librespot commit+SHA-256 gepind en
     geverifieerd vóór `cargo build`, gates vóór packaging.
2. **deploy/install/CDP-hardening (D-09, OPS-04/05/06)** (`620c9632`):
   - `deploy.sh` + `scripts/steam-machine-test.sh`: validatie van
     user/host/plugin/dir/port (veilige charset, geen leidende `-`, geen
     `..`), onbekende `--`-opties geweigerd in `deploy.sh`, `--` vóór
     SSH/SCP-positionele argumenten, `printf '%q'`-gequote remote paden in
     remote commando's.
   - `install.sh`: default nieuwste GitHub Release-tag, expliciete
     `--ref <release-tag>` en optionele `--sha256`-pin; exacte
     `Deckify.tar.gz`-entry uit `SHA256SUMS.txt` geverifieerd met
     `sha256sum -c -` vóór extractie, HTTPS-only curl, download-URL beperkt
     tot `github.com/Siroopfles/Deckify/releases/download/…`, onveilige
     archiefpaden geweigerd. Een `--ref` zonder release-assets (bv. kale
     commit) faalt gesloten — er is dan geen geverifieerde payload.
   - `scripts/steam-cdp-test.ps1`: `Invoke-Expression` verwijderd;
     `-Command`-shellstring wordt geweigerd met migratiemelding,
     `-CommandArgs`-argument-array wordt direct uitgevoerd; target/ports
     gevalideerd, `--` vóór SSH-target.
   - `scripts/steam-machine-test.{sh,ps1}`: `--out-dir`/`-OutDir` wordt
     direct naar een absoluut pad geresolveerd (vóór `cd`/`Push-Location`),
     invoervalidatie + `--`-separators, en de CDP-bundle wordt als echte
     ES-module geladen (default-export wrapper in een repo-lokale temp-dir)
     in plaats van host-side evaluatie van de bundle-source.
   - `scripts/cdp-tests/21-phase41-studio.mjs`: alle 6
     `new Function(fnStr)`-invariant-evaluaties vervangen door inline
     statische scope-invariant-berekening; `scripts/steam-cdp-verify.mjs`
     opnieuw gegenereerd met `scripts/build-cdp-bundle.mjs` (18/18 suites;
     de bundle was vóór de wijziging byte-reproduceerbaar uit de modules).

## Verification

- `bash -n deploy.sh install.sh scripts/steam-machine-test.sh` — OK.
  ShellCheck niet beschikbaar in deze omgeving (geen installs, Rule 3).
- `.venv/bin/python -m pytest tests/unit/test_github_env.py
  tests/unit/test_github_skill.py -x` — **20 passed** (lokaal, inclusief de
  nog niet gepushte workflow-bestanden; op de branch zelf faalt de
  pinning-assert tot task 1 landt).
- YAML-parse van alle vier workflows (`python3 -c yaml.safe_load`) — OK.
- `node --check scripts/steam-cdp-verify.mjs` en
  `scripts/cdp-tests/21-phase41-studio.mjs` — OK; bundle-wrapper import
  levert een functie op. `bash scripts/steam-machine-test.sh --verify-only
  --out-dir relative/out` — PASS.
- Negatieve checks: `deploy.sh --evil`, `deploy.sh -oProxyCommand=id` en
  `deploy.sh 'deck@host;id'` worden geweigerd; `install.sh --ref ../main`
  en een ongeldige `--sha256` worden geweigerd.
- Regressie 47-01/47-02-suites via pytest
  (settings-migratie, logging-redactie, multi-account OAuth,
  security-hardening, images, vdf, cdp-canvas): **98 passed** (+58 subtests).
  `python3 scripts/codegen.py --check`: 0 drift (contracts niet geraakt).
- Niet gedraaid: echte GitHub Actions-run (release/pages/codacy), echte
  release-install op een Deck, CDP-harness op apparaat, PowerShell-syntax
  (geen `pwsh` in deze omgeving) — zie UAT.

## Deviations from Plan

- **[Rule 4 / checkpoint] Task-1-push geblokkeerd door ontbrekende
  workflows-permissie** van de Muse GitHub App (403). Geen workaround
  geforceerd (geen PAT/gh-auth, geen alternatieve route); task 2 is wel
  gepusht en het plan blijft open tot de permissie er is.
- **[Rule 2] `install.sh --ref` accepteert alleen release-tags** (met
  optionele `--sha256`-pin), geen kale commits: een commit-tarball bevat
  geen gebouwde `dist/`/`bin/librespot` en geen `SHA256SUMS.txt`, dus
  installeren daarvan zou óf ongeverifieerd óf kapot zijn. Faalt gesloten
  met duidelijke melding.
- **[Rule 2] `steam-cdp-test.ps1 -Command` vervangen door `-CommandArgs`**;
  de oude string-parameter blijft bestaan maar gooit een migratiefout in
  plaats van stil iets anders te doen.
- Snapshot-push kan geen file-modes zetten; bestaande executable-bits op de
  branch blijven behouden omdat alleen inhoud wordt vervangen.

## Known Issues

- OPS-03/task 1 staat open tot de workflow-bestanden gepusht kunnen worden;
  `test_github_env.py` is tot dan rood op de branch (bewust).
- De librespot-tarball-SHA-256 vertrouwt op GitHub codeload-stabiliteit voor
  een vaste commit (twee downloads identiek op 2026-12-17); als GitHub het
  archiefformaat wijzigt, faalt de release gesloten en moet de checksum
  bewust worden bijgewerkt.
- `github/codeql-action` pin in `codacy.yml` (107d1bed, huidige `v3`) loopt
  voor op de oudere `v3`-pin in `ci.yml` (74c1aea9); harmoniseren kan bij de
  eerstvolgende pin-update.

## UAT (Djes / hardware / CI)

1. Geef de Muse GitHub App `workflows`-permissie (of commit de drie
   workflow-bestanden zelf), daarna task-1-push herhalen en
   `test_github_env.py` + `test_github_skill.py` op de branch groen zien.
2. Echte workflow-runs: release-tag → verify-gates + librespot-download/
   SHA-256 + packaging; deploy-pages zonder CNAME; codacy-scan met
   SARIF-upload.
3. `install.sh` op de Deck: default latest release, `--ref <tag>`, en een
   bewust foute `--sha256` die moet afbreken vóór installatie.
4. CDP-harness op Steam Machine/Deck via `steam-machine-test.sh` en `.ps1`
   (incl. relatief `-OutDir`/`--out-dir`), en `steam-cdp-test.ps1
   -CommandArgs …` op Windows.

## Self-Check: PARTIAL

Task 2 commit `620c9632` bestaat op de branch; task 1 bestanden bestaan
lokaal in de tree maar niet op de branch (403). Plan niet complete.
