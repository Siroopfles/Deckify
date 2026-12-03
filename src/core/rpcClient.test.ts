import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockCallableHandlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();

vi.mock("@decky/api", () => ({
  callable: (name: string) => {
    return async (...args: unknown[]) => {
      const handler = mockCallableHandlers.get(name);
      if (!handler) {
        throw new Error(`No mock handler registered for ${name}`);
      }
      return handler(...args);
    };
  },
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
  toaster: { toast: vi.fn() },
}));

import {
  RpcValidationError,
  isStrictValidationEnv,
  rpcClient,
  setStrictValidationOverride,
} from "./rpcClient";
import { TrackMetaSchema, StatusResponseSchema } from "../contracts/validators";
import * as v from "valibot";

const VALID_STATUS = {
  state: "playing",
  seq: 42,
  device_scope: "local",
  authenticated: true,
  librespot_running: true,
  play_state: "playing",
  track: {
    name: "Test Track",
    artist: "Test Artist",
    album: "Test Album",
    duration_ms: 180000,
    extra_spotify_field: "allowed_passthrough",
  },
  position_ms: 12000,
  is_playing: true,
  volume: 75,
};

describe("rpcClient contract validation", () => {
  beforeEach(() => {
    mockCallableHandlers.clear();
    setStrictValidationOverride(null);
  });

  afterEach(() => {
    setStrictValidationOverride(null);
    vi.restoreAllMocks();
  });

  it("defaults to strict validation in Vitest", () => {
    expect(isStrictValidationEnv()).toBe(true);
  });

  it("accepts valid StatusResponse and preserves passthrough fields on TrackMeta", async () => {
    mockCallableHandlers.set("get_status", async () => VALID_STATUS);
    const res = await rpcClient.getStatus();
    expect(res.seq).toBe(42);
    expect(res.state).toBe("playing");
    expect((res.track as Record<string, unknown>)?.extra_spotify_field).toBe("allowed_passthrough");
  });

  it("throws RpcValidationError in strict mode when seq is missing or state is invalid", async () => {
    mockCallableHandlers.set("get_status", async () => ({
      ...VALID_STATUS,
      seq: undefined,
      state: "bogus_state",
    }));

    await expect(rpcClient.getStatus()).rejects.toThrow(RpcValidationError);
  });

  it("logs console.warn and returns raw payload in production mode", async () => {
    setStrictValidationOverride(false);
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const invalidPayload = {
      ...VALID_STATUS,
      seq: undefined,
      state: "bogus_state",
    };
    mockCallableHandlers.set("get_status", async () => invalidPayload);

    const res = await rpcClient.getStatus();
    expect(res).toEqual(invalidPayload);
    expect(warnSpy).toHaveBeenCalledTimes(1);
  });

  it("enforces looseObject on TrackMetaSchema and strict object on StatusResponseSchema", () => {
    const loose = v.safeParse(TrackMetaSchema, {
      name: "Song",
      artist: "Artist",
      album: "Album",
      duration_ms: 1000,
      upstream_extra: 123,
    });
    expect(loose.success).toBe(true);

    const strictExtra = v.safeParse(StatusResponseSchema, {
      ...VALID_STATUS,
      unexpected_internal_field: true,
    });
    expect(strictExtra.success).toBe(false);
  });
});
