import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mockCallableHandlers = new Map<string, (...args: unknown[]) => Promise<unknown>>();

vi.mock("react", () => ({
  useEffect: vi.fn(),
  useState: vi.fn(),
  useRef: vi.fn(() => ({ current: null })),
  useCallback: vi.fn((fn: unknown) => fn),
  default: {},
}));

vi.mock("react/jsx-dev-runtime", () => ({
  jsxDEV: vi.fn(),
  Fragment: Symbol("Fragment"),
}));

vi.mock("react/jsx-runtime", () => ({
  jsx: vi.fn(),
  jsxs: vi.fn(),
  Fragment: Symbol("Fragment"),
}));

vi.mock("@decky/ui", () => ({
  showModal: vi.fn(),
}));

vi.mock("../components/DeckifyExpandedModal", () => ({
  DeckifyExpandedModal: vi.fn(),
}));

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
import {
  AlbumItemSchema,
  ArtistItemSchema,
  DuckingStateSchema,
  EpisodeItemSchema,
  FeatureStatusSchema,
  GenericOkResultSchema,
  PlaybackStateSchema,
  PlaylistItemSchema,
  PodcastShowSchema,
  QueueItemSchema,
  SpotifyDeviceSchema,
  StatusResponseSchema,
  TrackMetaSchema,
} from "../contracts/validators";
import {
  backendControlPlayback,
  backendGetStatus,
  backendStart,
} from "./pluginRuntime";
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
    expect((res.track as unknown as Record<string, unknown>)?.extra_spotify_field).toBe("allowed_passthrough");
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

  it("allows extra upstream fields on external catalog/device schemas (v.looseObject)", () => {
    const cases: Array<[v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>, Record<string, unknown>]> = [
      [PlaylistItemSchema, { id: "p1", name: "Mix", uri: "spotify:playlist:1", snapshot_id: "snap" }],
      [AlbumItemSchema, { id: "a1", name: "LP", artist: "Art", uri: "spotify:album:1", release_year: 2026 }],
      [ArtistItemSchema, { id: "ar1", name: "Band", popularity: 88 }],
      [EpisodeItemSchema, { id: "e1", name: "Ep 1", show_name: "Pod", uri: "spotify:episode:1", explicit: false }],
      [PodcastShowSchema, { id: "s1", name: "Pod", uri: "spotify:show:1", languages: ["en"] }],
      [QueueItemSchema, { name: "Q1", artist: "Art", album: "Alb", duration_ms: 123000, context: "radio" }],
      [SpotifyDeviceSchema, { id: "d1", name: "Deck", type: "Computer", is_active: true, firmware: "1.2" }],
    ];

    for (const [schema, payload] of cases) {
      const res = v.safeParse(schema, payload);
      expect(res.success).toBe(true);
      if (res.success) {
        expect(res.output).toMatchObject(payload);
      }
    }
  });

  it("rejects missing required fields on strict internal schemas", () => {
    expect(v.safeParse(FeatureStatusSchema, { feature_id: "eco", label: "Eco" }).success).toBe(false);
    expect(v.safeParse(DuckingStateSchema, { is_ducked: true }).success).toBe(false);
    expect(v.safeParse(PlaybackStateSchema, { state: "playing", seq: 1 }).success).toBe(false);
    expect(v.safeParse(StatusResponseSchema, { authenticated: true }).success).toBe(false);
  });

  it("exposes pluginRuntime backend* exports delegating to rpcClient", async () => {
    expect(backendGetStatus).toBe(rpcClient.getStatus);
    expect(backendControlPlayback).toBe(rpcClient.controlPlayback);
    expect(backendStart).toBe(rpcClient.startLibrespot);

    mockCallableHandlers.set("control_playback", async (action, backend) => ({
      ok: action === "play" && backend === "librespot",
    }));
    const res = await backendControlPlayback("play", "librespot");
    expect(res.ok).toBe(true);
  });

  it("GenericOkResultSchema accepts { ok: true } and passthrough extra fields", () => {
    const parsed = v.safeParse(GenericOkResultSchema, {
      ok: true,
      count: 10,
      extra_nested: { foo: "bar" },
    });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.output).toMatchObject({
        ok: true,
        count: 10,
        extra_nested: { foo: "bar" },
      });
    }
  });

  it("rpcClient.getFeatureStatuses validates both FeatureStatus[] and { ok?: boolean; features?: FeatureStatus[] }", async () => {
    const sampleFeature = {
      feature_id: "eco",
      label: "Handheld Battery Eco-Mode",
      enabled: true,
      running: false,
    };

    mockCallableHandlers.set("get_feature_statuses", async () => [sampleFeature]);
    const arrayRes = await rpcClient.getFeatureStatuses();
    expect(arrayRes).toEqual([sampleFeature]);

    mockCallableHandlers.set("get_feature_statuses", async () => ({
      ok: true,
      features: [sampleFeature],
    }));
    const objRes = await rpcClient.getFeatureStatuses();
    expect(objRes).toEqual({ ok: true, features: [sampleFeature] });
  });

  it("rpcClient.getImage and rpcClient.toggleLike route through invokeValidated with get_image and toggle_like_track", async () => {
    mockCallableHandlers.set("get_image", async (url) => ({
      ok: true,
      data_url: `data:image/png;base64,${String(url)}`,
    }));
    const imgRes = await rpcClient.getImage("https://i.scdn.co/image/test");
    expect(imgRes).toEqual({
      ok: true,
      data_url: "data:image/png;base64,https://i.scdn.co/image/test",
    });

    mockCallableHandlers.set("toggle_like_track", async (trackId, like) => ({
      ok: true,
      is_liked: like === null ? true : Boolean(like),
      track_id: trackId,
    }));
    const likeRes = await rpcClient.toggleLike("track-123", null);
    expect(likeRes.ok).toBe(true);
    expect(likeRes.is_liked).toBe(true);
  });

  it("rpcClient.setNativeMix routes through invokeOk with set_native_playlist_mix", async () => {
    const calls: unknown[][] = [];
    mockCallableHandlers.set("set_native_playlist_mix", async (...args) => {
      calls.push(args);
      return { ok: true };
    });

    const res = await rpcClient.setNativeMix("playlist-1", true, true);
    expect(res).toEqual({ ok: true });
    expect(calls).toEqual([["playlist-1", true, true]]);
  });

  it("rpcClient.clearOfflineOutbox forwards status filter when provided and omits args otherwise", async () => {
    const calls: unknown[][] = [];
    mockCallableHandlers.set("clear_offline_outbox", async (...args) => {
      calls.push(args);
      return { ok: true, cleared: args[0] === "failed" ? 2 : 5 };
    });

    const filtered = await rpcClient.clearOfflineOutbox("failed");
    expect(filtered).toEqual({ ok: true, cleared: 2 });

    const all = await rpcClient.clearOfflineOutbox();
    expect(all).toEqual({ ok: true, cleared: 5 });

    expect(calls).toEqual([["failed"], []]);
  });
});
