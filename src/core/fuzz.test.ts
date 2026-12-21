import { describe, it, expect, vi } from "vitest";
import fc from "fast-check";
import * as v from "valibot";
import {
  DevicesResultSchema,
  FeatureStatusesResultSchema,
  LyricsResultSchema,
  PlaybackSpeedResultSchema,
  PlaybackStateSchema,
  QueueResultSchema,
  RpcEnvelopeSchema,
  RpcResultSchema,
  SpotifyDeviceSchema,
  StatusResponseSchema,
  TrackMetaSchema,
} from "../contracts/validators";
import { formatMs, parseLrc } from "../utils";
import {
  formatPlaybackSpeed,
  formatRemainingTime,
  getNextCycleSpeed,
  isSpokenContent,
} from "../shared/utils/playback";
import { RpcValidationError, invokeValidated } from "./rpcClient";

const { mockRpcReturn } = vi.hoisted(() => ({
  mockRpcReturn: { value: null as unknown },
}));

vi.mock("@decky/api", () => ({
  callable: () => async () => mockRpcReturn.value,
}));

const FUZZ_PROFILE =
  (typeof process !== "undefined" && process.env?.DECKIFY_FUZZ_PROFILE?.trim().toLowerCase()) || "pr";
const NUM_RUNS = FUZZ_PROFILE === "nightly" ? 5000 : 100;
const FUZZ_SEED = Number(
  (typeof process !== "undefined" && process.env?.DECKIFY_FUZZ_SEED) || "20260405",
);

const FUZZ_PARAMS: fc.Parameters<unknown> = {
  numRuns: NUM_RUNS,
  seed: Number.isFinite(FUZZ_SEED) ? FUZZ_SEED : 20260405,
};

const CONTRACT_SCHEMAS = [
  ["RpcEnvelopeSchema", RpcEnvelopeSchema],
  ["RpcResultSchema", RpcResultSchema],
  ["TrackMetaSchema", TrackMetaSchema],
  ["SpotifyDeviceSchema", SpotifyDeviceSchema],
  ["PlaybackStateSchema", PlaybackStateSchema],
  ["StatusResponseSchema", StatusResponseSchema],
  ["LyricsResultSchema", LyricsResultSchema],
  ["QueueResultSchema", QueueResultSchema],
  ["DevicesResultSchema", DevicesResultSchema],
  ["FeatureStatusesResultSchema", FeatureStatusesResultSchema],
  ["PlaybackSpeedResultSchema", PlaybackSpeedResultSchema],
] as const;

describe("fast-check property fuzzing (TEST-03, D-09)", () => {
  it("Valibot contract schemas never throw on arbitrary payloads", () => {
    fc.assert(
      fc.property(fc.anything(), (payload) => {
        for (const [, schema] of CONTRACT_SCHEMAS) {
          const parsed = v.safeParse(schema, payload);
          expect(typeof parsed.success).toBe("boolean");
        }
      }),
      FUZZ_PARAMS,
    );
  });

  it("parseLrc and formatMs handle arbitrary strings and edge-case numbers safely", () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.string(),
          fc.array(
            fc.tuple(
              fc.integer({ min: -10, max: 999 }),
              fc.integer({ min: -10, max: 99 }),
              fc.integer({ min: 0, max: 999 }),
              fc.string(),
            ),
            { maxLength: 20 },
          ).map((rows) =>
            rows.map(([m, s, ms, txt]) => `[${m}:${String(s).padStart(2, "0")}.${ms}]${txt}`).join("\n"),
          ),
        ),
        (rawLrc) => {
          const lines = parseLrc(rawLrc);
          expect(Array.isArray(lines)).toBe(true);
          for (let i = 1; i < lines.length; i++) {
            expect(lines[i].time_ms).toBeGreaterThanOrEqual(lines[i - 1].time_ms);
          }
        },
      ),
      FUZZ_PARAMS,
    );

    fc.assert(
      fc.property(
        fc.oneof(fc.double(), fc.integer(), fc.constant(NaN), fc.constant(Infinity), fc.constant(-Infinity)),
        (ms) => {
          const formatted = formatMs(ms);
          expect(typeof formatted).toBe("string");
          expect(formatted.length).toBeGreaterThan(0);
        },
      ),
      FUZZ_PARAMS,
    );
  });

  it("playback helpers handle arbitrary speeds, durations, and malformed TrackMeta", () => {
    fc.assert(
      fc.property(
        fc.oneof(fc.double(), fc.integer(), fc.constant(NaN), fc.constant(Infinity), fc.constant(-Infinity)),
        (speed) => {
          const formatted = formatPlaybackSpeed(speed);
          expect(typeof formatted).toBe("string");
          expect(formatted.endsWith("x")).toBe(true);

          const next = getNextCycleSpeed(speed);
          expect(Number.isFinite(next)).toBe(true);
          expect(next).toBeGreaterThan(0);
        },
      ),
      FUZZ_PARAMS,
    );

    fc.assert(
      fc.property(
        fc.option(fc.oneof(fc.double(), fc.integer(), fc.constant(NaN), fc.constant(Infinity)), { nil: undefined }),
        fc.option(fc.oneof(fc.double(), fc.integer(), fc.constant(NaN), fc.constant(Infinity)), { nil: undefined }),
        (durationMs, resumeMs) => {
          const out = formatRemainingTime(durationMs, resumeMs);
          expect(typeof out).toBe("string");
        },
      ),
      FUZZ_PARAMS,
    );

    fc.assert(
      fc.property(
        fc.option(
          fc.record(
            {
              name: fc.string(),
              artist: fc.string(),
              album: fc.string(),
              duration_ms: fc.integer({ min: 0, max: 10_000_000 }),
              uri: fc.option(fc.string(), { nil: undefined }),
              media_type: fc.option(fc.string(), { nil: undefined }),
            },
            { requiredKeys: ["name", "artist", "album", "duration_ms"] },
          ),
          { nil: null },
        ),
        (track) => {
          const spoken = isSpokenContent(track);
          expect(typeof spoken).toBe("boolean");
        },
      ),
      FUZZ_PARAMS,
    );
  });

  it("untrusted CDP/API payloads rejected cleanly via RpcValidationError without crashing", async () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const untrustedArb = fc.oneof(
        fc.anything(),
        fc.constant(null),
        fc.constant(undefined),
        fc.constant({ ok: "not-a-bool", is_playing: 123 }),
        fc.constant({ ok: true, track: { title: 42 } }),
        fc.constant([1, 2, 3]),
        fc.constant("<script>alert(1)</script>"),
      );
      await fc.assert(
        fc.asyncProperty(untrustedArb, async (untrusted) => {
          mockRpcReturn.value = untrusted;
          const parsed = v.safeParse(StatusResponseSchema, untrusted);
          const result = await invokeValidated("get_status", StatusResponseSchema);
          if (!parsed.success) {
            const err = new RpcValidationError("fuzz_method", parsed.issues);
            expect(err.name).toBe("RpcValidationError");
            expect(err.message).toContain("fuzz_method");
            expect(result).toMatchObject({
              ok: false,
              error: {
                code: "validation_error",
                retryable: false,
                message: expect.stringContaining("get_status"),
              },
            });
          } else {
            expect(result).toEqual(parsed.output);
          }
        }),
        { ...FUZZ_PARAMS, numRuns: Math.min(NUM_RUNS, 100) },
      );
    } finally {
      warnSpy.mockRestore();
    }
  });
});
