# Deckify Contracts

Cross-language contract artifacts generated from the Python Single Source of Truth in `py_modules/contracts/` by `scripts/codegen.py` (pure-stdlib Python, LF line endings).

## Generated Artifacts

| File | Description |
|------|-------------|
| `contracts/common.schema.json` | JSON Schema Draft-07 for common RPC envelope and error contracts (self-contained `$ref` definitions) |
| `contracts/features.schema.json` | JSON Schema Draft-07 for optional feature status contracts |
| `contracts/library.schema.json` | JSON Schema Draft-07 for library, lyrics (`SyncedLine.time_ms`), and chord bindings contracts |
| `contracts/playback.schema.json` | JSON Schema Draft-07 for playback FSM state and device contracts |
| `contracts/settings.schema.json` | JSON Schema Draft-07 for `SettingsV2` domain contracts |
| `contracts/rpc.schema.json` | JSON Schema Draft-07 for RPC response contracts plus top-level `methods` map from `RPC_SPECS` (self-contained transitive `definitions`) |
| `py_modules/core/default_settings_gen.py` | Generated `DEFAULT_SETTINGS` dictionary derived directly from `SettingsV2` (including evaluated `default_factory()` values) |
| `src/contracts/rpc.ts` | Generated TypeScript interfaces for all Python contract dataclasses |
| `src/contracts/validators.ts` | Generated Valibot schemas (`v.strictObject` / `v.looseObject`) with `FieldMeta` numeric bounds (`v.integer()`/`v.finite()`/`v.minValue`/`v.maxValue`/`v.multipleOf` on ints only) |
| `src/contracts/settingsMeta.ts` | Tree-shakeable per-section metadata exports (`AUDIO_SETTINGS_META`, `OVERLAY_SETTINGS_META`, `PLAYBACK_SETTINGS_META`, `FEATURES_SETTINGS_META`, `CHORDS_SETTINGS_META`, `SOUNDTRACKS_SETTINGS_META`) plus composed `SETTINGS_META` |
| `src/contracts/types.ts` | Normalized LF TypeScript domain contracts with generated `EngineSettings`, `RpcEnvelope` re-export, `SyncedLine.time_ms`, and null-safe `normalizeFeatureStatuses` / `isFeatureActive` |

## Commands

- Regenerate all artifacts: `pnpm run codegen`
- Verify no drift (CI & pre-commit gate): `pnpm run codegen:check`
