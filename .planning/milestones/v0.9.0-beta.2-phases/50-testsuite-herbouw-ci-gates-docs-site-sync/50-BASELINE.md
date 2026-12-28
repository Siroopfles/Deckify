# Phase 50 Coverage & Config Baseline

**Datum:** 2026-12-21  
**Branch:** `gsd/phase-50-testsuite-herbouw-ci-gates-docs-site-sync`  
**Doel:** Vastgelegde uitgangsmeting per laag (D-02, TEST-08, T-50-03) voordat de ratchet-plannen (50-03 t/m 50-19) de vloeren richting 100% optrekken.

---

## 1. Config-bron Consolidatie (A1)

### Voor consolidatie
`python3 -m coverage debug config` toonde dat `.coveragerc` **als enige** werd gelezen en `pyproject.toml` `[tool.coverage]` stil overschaduwde:

| Veld | `.coveragerc` (oude effectieve waarde) | `pyproject.toml` (genegeerd) |
|------|----------------------------------------|------------------------------|
| `config_file` | `.coveragerc` | — |
| `branch` | `False` | `False` (niet ingesteld) |
| `fail_under` | `0.0` | `95` |

### Na consolidatie
`.coveragerc` is verwijderd uit de repository. `python3 -m coverage debug config` leest uitsluitend `pyproject.toml`:

| Veld | `pyproject.toml` (enige bron) |
|------|-------------------------------|
| `config_file` | `pyproject.toml` |
| `source` | `["py_modules", "main"]` |
| `branch` | `True` |
| `fail_under` | `83.0` (totale ratchet-startwaarde; harde 100 pas in plan 50-19) |
| Per-laag floors | `scripts/coverage_ratchet.json` (`core`, `contracts`, `domains` op `>= 95.0`) |

### `exclude_lines` audit (per regel gemotiveerd)

| Patroon | Status | Motivatie |
|---------|--------|-----------|
| `pragma: no cover` | behouden | Alleen toegestaan met expliciete reden in de code (gecontroleerd door `scripts/check_test_theater.py` uit 50-02). |
| `def __repr__` | behouden | Debug-weergave zonder businesslogica. |
| `raise AssertionError` | behouden | Onbereikbare verdedigingsassertions. |
| `raise NotImplementedError` | behouden | Abstracte interface-placeholders. |
| `if __name__ == .__main__.:` | behouden | CLI-entrypoint guards die in losse unit-tests niet direct als module worden uitgevoerd. |
| `except ImportError:` | behouden | Optionele platform-/SteamOS-importfallbacks (pure-stdlib omgeving). |

---

## 2. Python Per-Laag Baseline

**Commando:**
```bash
python3 -m pytest tests/unit tests/contract tests/integration tests/e2e \
  --cov=py_modules --cov=main --cov-branch --cov-report=json:/tmp/deckify_py_cov.json -q
```
**Omgeving:** Python 3.13.13 (Termux / aarch64), `pytest 9.2.0`, `coverage 7.18.0`, `pytest-cov 7.0.0`, `pytest-asyncio 1.5.0`, `vcrpy 9.4.2`.  
**Testresultaat:** 1618 passed, 43 failed, 6 skipped, 141 subtests passed (duur: 4m21s). De 43 failures zijn voornamelijk pre-existing theater-tests (`test_e2e_requirements.py`) en module-level/mocking failures die in plannen 50-03 t/m 50-08 worden opgelost.

| Laag | Bestanden | Lines | Line % | Branches | Branch % | Combined % | Ratchet Floor (`coverage_ratchet.json`) |
|------|-----------|-------|--------|----------|----------|------------|------------------------------------------|
| `contracts` | 7 | 751 / 751 | 100.00% | 13 / 14 | 92.86% | 99.87% | **99.8%** |
| `core` | 32 | 4938 / 5470 | 90.27% | 1544 / 1968 | 78.46% | 87.15% | **95.0%** *(vergrendeld ≥ 95 per D-02)* |
| `domains` | 28 | 6710 / 7485 | 89.65% | 2373 / 2940 | 80.71% | 87.13% | **95.0%** *(vergrendeld ≥ 95 per D-02)* |
| `features` | 27 | 5868 / 7044 | 83.30% | 1900 / 2696 | 70.47% | 79.75% | **79.0%** |
| `integrations` | 26 | 4014 / 4867 | 82.47% | 1293 / 1856 | 69.67% | 78.94% | **78.0%** |
| `rpc` | 6 | 851 / 1288 | 66.07% | 66 / 170 | 38.82% | 62.89% | **62.0%** |
| `main` | 1 | 184 / 199 | 92.46% | 23 / 34 | 67.65% | 88.84% | **88.0%** |
| `other` | 1 | 14 / 14 | 100.00% | 0 / 0 | 100.00% | 100.00% | *(niet apart geratchet)* |
| **TOTAL** | **128** | **23330 / 27118** | **86.03%** | **7212 / 9678** | **74.52%** | **83.00%** | **`fail_under = 83` in `pyproject.toml`** |

**Ratchet-beleid (D-02):** `core`, `contracts` en `domains` worden **nooit** onder de oude 95-norm gezet, ook al ligt de gemeten combined (lines + branches) baseline van `core` (87.15%) en `domains` (87.13%) onder 95% zodra branch-coverage aan staat. Dat gat wordt met echte tests gedicht in plannen 50-05 t/m 50-08.

---

## 3. Vitest Per-Laag Baseline

**Commando:** read-only Vitest baseline over alle zes `src/`-lagen plus root-bestanden (voorafgaand aan `jsdom`/RTL-migratie).  
**Testresultaat:** 74/74 testbestanden, 844/844 tests groen.

| Laag | Status in baseline | Opmerking |
|------|--------------------|-----------|
| `app` | opgenomen in `vitest.config.ts` `include` | Bulk RTL-migratie in plan 50-09 |
| `contracts` | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| `core` | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| `features` | opgenomen in `vitest.config.ts` `include` | Bulk RTL-migratie in plannen 50-10 en 50-11 |
| `i18n` | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| `shared` | opgenomen in `vitest.config.ts` `include` | Bulk RTL-migratie in plan 50-09 |
| `root` (`src/index.tsx`, `src/utils.ts`) | opgenomen in `vitest.config.ts` `include` | Target 100% in plan 50-12 |
| **TOTAL** | **73.79% lines / 60.86% branches** | `perFile: true`, ratchet-start drempels in `vitest.config.ts`: 70% lines/functions/statements, 55% branches |

---

## 3b. Plan 50-10 — `src/features/` (excl. `settings/`) Per-File Coverage Meting

**Datum:** 2026-12-21 (na RTL-migratie van alle 18 niet-settings feature-testbestanden + ESLint splits)  
**Resultaat:** 20/20 testbestanden, 159/159 tests groen. Totaal niet-settings `src/features/`: **69.07% lines, 62.91% functions, 66.70% statements**.  
**Status 100%-ratchet (D-02):** `vitest.config.ts` globale vloeren blijven ongewijzigd (70% lines/functions/statements, 55% branches); de 100%-glob threshold op `src/features/**` is nog **niet** ingeschakeld omdat 27 bestanden nog onder 100% zitten (onderstaande gatenlijst). Na deze meting zijn aanvullende RTL-tests toegevoegd voor `RecentTab.tsx`, `LikedSongsTab.tsx` en `AudioFeaturesFilterModal.tsx`.

| Bestand | Lines % | Branches % | Functions % | Statements % |
|---------|---------|------------|-------------|--------------|
| `src/features/library/LikedSongsTab.tsx` | 0.0% *(test toegevoegd)* | 0.0% | 0.0% | 0.0% |
| `src/features/library/RecentTab.tsx` | 0.0% *(test toegevoegd)* | 0.0% | 0.0% | 0.0% |
| `src/features/library/AudioFeaturesFilterModal.tsx` | 11.3% *(test toegevoegd)* | 0.0% | 0.0% | 10.4% |
| `src/features/library/PlaylistCleanerModal.tsx` | 22.7% | 24.1% | 17.6% | 21.4% |
| `src/features/local/LocalTrackList.tsx` | 44.5% | 38.3% | 42.9% | 43.8% |
| `src/features/playback/NowPlayingTab.tsx` | 47.5% | 44.2% | 52.1% | 44.9% |
| `src/features/playback/NowPlayingControlsLeaf.tsx` | 49.6% | 42.5% | 55.5% | 45.6% |
| `src/features/local/LocalMusicTab.tsx` | 56.4% | 47.5% | 41.9% | 53.2% |
| `src/features/playback/LyricsTab.tsx` | 63.8% | 72.6% | 59.0% | 62.4% |
| `src/features/library/PlaylistsTab.tsx` | 64.7% | 55.0% | 51.0% | 60.9% |
| `src/features/soundtracks/SoundtrackProfileEditor.tsx` | 69.1% | 90.6% | 55.3% | 69.1% |
| `src/features/library/DiscoveryTab.tsx` | 76.8% | 59.3% | 69.3% | 74.9% |
| `src/features/playback/QueueTab.tsx` | 77.6% | 60.2% | 74.3% | 73.9% |
| `src/features/playback/DevicesTab.tsx` | 79.6% | 63.0% | 81.0% | 77.7% |
| `src/features/library/PlaylistDetailView.tsx` | 79.8% | 40.0% | 65.8% | 73.2% |
| `src/features/library/SearchTab.tsx` | 80.4% | 66.7% | 76.8% | 78.8% |
| `src/features/stats/StatsTab.tsx` | 82.5% | 57.6% | 73.5% | 80.9% |
| `src/features/onboarding/OnboardingWizardModal.tsx` | 83.2% | 72.0% | 61.4% | 77.0% |
| `src/features/soundtracks/GameEqModal.tsx` | 84.1% | 81.5% | 70.0% | 83.4% |
| `src/features/library/VoiceSearchLeaf.tsx` | 85.3% | 61.9% | 95.2% | 83.3% |
| `src/features/library/PlaylistPickerModal.tsx` | 88.0% | 69.2% | 73.5% | 86.8% |
| `src/features/library/AlbumsTab.tsx` | 88.1% | 63.5% | 82.6% | 88.4% |
| `src/features/soundtracks/SoundtracksTab.tsx` | 88.2% | 66.3% | 85.5% | 88.0% |
| `src/features/library/ArtistsTab.tsx` | 89.7% | 62.9% | 83.3% | 87.8% |
| `src/features/library/PodcastsTab.tsx` | 92.5% | 66.0% | 84.0% | 92.5% |
| `src/features/soundtracks/soundtrackUtils.ts` | 97.2% | 84.9% | 100.0% | 92.9% |
| `src/features/playback/lyricsParsing.ts` | 98.5% | 80.3% | 84.6% | 94.9% |

---

## 3c. Plan 50-11 — `src/features/settings/` Per-File Coverage Meting

**Datum:** 2026-12-21 (na RTL-migratie + sectie-split `general/audio/playback/controls/system` + ESLint cap 70 → 45)  
**Resultaat:** 8/8 testbestanden, 57/57 tests groen.  
**Status 100%-ratchet (D-02):** 21/22 bestanden in `src/features/settings/` meten nog onder 100% per-file coverage; `vitest.config.ts` globale vloeren blijven daarom ongewijzigd (70% lines/functions/statements, 55% branches) zonder valse `v8 ignore`-comments of stille threshold-verlaging.

| Bestand | Lines % | Branches % | Functions % | Statements % |
|---------|---------|------------|-------------|--------------|
| `src/features/settings/PrivacyDiagnosticsCard.tsx` | 19.31% | 18.33% | 17.39% | 18.68% |
| `src/features/settings/settingsRegistry.ts` | 35.71% | 12.50% | 40.00% | 35.00% |
| `src/features/settings/SafeModeRecoveryCard.tsx` | 39.13% | 32.23% | 46.15% | 39.45% |
| `src/features/settings/StorageDashboardCard.tsx` | 48.05% | 57.00% | 35.71% | 47.19% |
| `src/features/settings/settingsIntegrationCards.tsx` | 49.67% | 37.17% | 38.96% | 40.20% |
| `src/features/settings/AudioDspCategory.tsx` | 50.00% | 28.57% | 35.71% | 50.00% |
| `src/features/settings/AccountsCard.tsx` | 52.14% | 48.97% | 43.24% | 51.80% |
| `src/features/settings/BackupManagerCard.tsx` | 53.84% | 45.67% | 45.16% | 51.69% |
| `src/features/settings/ControlsChordsCategory.tsx` | 54.83% | 52.00% | 44.44% | 55.55% |
| `src/features/settings/PlaybackEngineCategory.tsx` | 56.89% | 38.02% | 41.17% | 55.00% |
| `src/features/settings/settingsPlaybackCards.tsx` | 59.11% | 46.74% | 45.58% | 50.95% |
| `src/features/settings/settingsSystemCards.tsx` | 59.22% | 32.17% | 61.29% | 54.57% |
| `src/features/settings/SettingsTab.tsx` | 59.67% | 46.34% | 42.10% | 60.00% |
| `src/features/settings/settingsCardHelpers.ts` | 61.53% | 41.66% | 66.66% | 61.53% |
| `src/features/settings/SystemStorageCategory.tsx` | 62.91% | 33.33% | 52.50% | 61.14% |
| `src/features/settings/settingsAudioCards.tsx` | 72.00% | 64.44% | 62.12% | 69.23% |
| `src/features/settings/LatencyCalibrationModal.tsx` | 76.15% | 60.43% | 81.48% | 71.72% |
| `src/features/settings/AppearanceHudCategory.tsx` | 76.47% | 81.81% | 50.00% | 76.47% |
| `src/features/settings/DeckyHealthRow.tsx` | 89.47% | 58.33% | 80.00% | 77.27% |
| `src/features/settings/ChordBindingsCard.tsx` | 92.18% | 83.19% | 72.13% | 89.60% |
| `src/features/settings/GeneralCategory.tsx` | 100.00% | 50.00% | 100.00% | 100.00% |
| `src/features/settings/settingsCards.tsx` | 100.00% | 100.00% | 100.00% | 100.00% |

---

## 4. Omgevingsafwijking (Termux)

- `hypothesis==6.173.3` faalt bij het bouwen op `aarch64-unknown-linux-android` omdat de build-dependency `maturin` geen ondersteunde `rustup` target triple vindt.
- `coverage==7.18.0`, `pytest-cov==7.0.0`, `pytest-asyncio==1.5.0`, `vcrpy==9.4.2`, `pytest==9.2.0` en `PyYAML==6.0.4` zijn alle succesvol geïnstalleerd en werken.
- Op GitHub Actions (`ubuntu-latest`, Python 3.11) blijft de volledige `requirements-dev.txt` inclusief `hypothesis==6.173.3` exact gepind.
