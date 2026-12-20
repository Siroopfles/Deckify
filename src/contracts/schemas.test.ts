import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import * as v from "valibot";
import * as validators from "./validators";

const fixtures = JSON.parse(
  readFileSync(resolve(process.cwd(), "tests/contract/fixtures/strict_schemas_fixtures.json"), "utf8"),
) as Record<string, { valid: Record<string, unknown>; invalid_extra_key: Record<string, unknown> }>;

const STRICT_SCHEMA_NAMES = [
  "RpcErrorSchema",
  "RpcEnvelopeSchema",
  "RpcResultSchema",
  "FeatureStatusSchema",
  "PlaybackIntentSchema",
  "PlaybackStateSchema",
  "StatusResponseSchema",
  "DuckingStateSchema",
  "AudioSettingsSchema",
  "OverlaySettingsSchema",
  "PlaybackSettingsSchema",
  "FeaturesSettingsSchema",
  "ChordsSettingsSchema",
  "SoundtracksSettingsSchema",
  "SettingsV2Schema",
  "StartEngineResultSchema",
  "AuthStatusResultSchema",
  "StartOAuthResultSchema",
  "SeekResultSchema",
  "ShuffleResultSchema",
  "RepeatResultSchema",
  "SettingMutationResultSchema",
  "DuckingMutationResultSchema",
  "LyricsResultSchema",
  "LyricsOffsetResultSchema",
  "PlaybackSpeedResultSchema",
  "TravelModeResultSchema",
] as const;

type StrictSchemaName = (typeof STRICT_SCHEMA_NAMES)[number];

describe("cross-language v.strictObject contract schemas (TEST-03)", () => {
  it("covers all 27 v.strictObject schemas exported by validators.ts", () => {
    const exportedStrict = Object.entries(validators)
      .filter(([, schema]) => (schema as { type?: string })?.type === "strict_object")
      .map(([name]) => name)
      .sort();
    expect(exportedStrict).toEqual([...STRICT_SCHEMA_NAMES].sort());
    expect(Object.keys(fixtures).sort()).toEqual([...STRICT_SCHEMA_NAMES].sort());
  });

  for (const name of STRICT_SCHEMA_NAMES) {
    describe(name, () => {
      const schema = validators[name] as v.GenericSchema;
      const entry = fixtures[name as StrictSchemaName] as {
        valid: Record<string, unknown>;
        invalid_extra_key: Record<string, unknown>;
      };

      it("accepts canonical Python-serialized payload", () => {
        const result = v.safeParse(schema, entry.valid);
        if (!result.success) {
          throw new Error(
            `${name} rejected valid Python fixture: ${JSON.stringify(result.issues, null, 2)}`,
          );
        }
        expect(result.success).toBe(true);
      });

      it("rejects unexpected extra key", () => {
        const result = v.safeParse(schema, entry.invalid_extra_key);
        expect(result.success).toBe(false);
      });
    });
  }
});
