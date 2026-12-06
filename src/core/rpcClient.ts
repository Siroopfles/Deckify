import { callable } from "@decky/api";
import * as v from "valibot";
import { withAbortSignal } from "./coalesce";
import type { StatusResponse as LegacyStatusResponse } from "../contracts/types";
import type {
  AuthStatusResult,
  DevicesResult,
  DuckingMutationResult,
  DuckingState,
  FeatureStatusesResult,
  LyricsOffsetResult,
  LyricsResult,
  PlaybackSpeedResult,
  QueueResult,
  RepeatResult,
  RpcResult,
  SeekResult,
  SettingMutationResult,
  ShuffleResult,
  StartEngineResult,
  StartOAuthResult,
  ToggleLikeResult,
  TravelModeResult,
} from "../contracts/rpc";
import {
  AuthStatusResultSchema,
  DevicesResultSchema,
  DuckingMutationResultSchema,
  DuckingStateSchema,
  FeatureStatusesResultSchema,
  LyricsOffsetResultSchema,
  LyricsResultSchema,
  PlaybackSpeedResultSchema,
  QueueResultSchema,
  RepeatResultSchema,
  RpcResultSchema,
  SeekResultSchema,
  SettingMutationResultSchema,
  ShuffleResultSchema,
  StartEngineResultSchema,
  StartOAuthResultSchema,
  StatusResponseSchema,
  ToggleLikeResultSchema,
  TravelModeResultSchema,
} from "../contracts/validators";

export class RpcValidationError extends Error {
  public readonly method: string;
  public readonly issues: v.BaseIssue<unknown>[];

  constructor(method: string, issues: v.BaseIssue<unknown>[]) {
    const summary = issues
      .slice(0, 3)
      .map((issue) => {
        const path = issue.path?.map((p) => String(p.key)).join(".") || "<root>";
        return `${path}: ${issue.message}`;
      })
      .join("; ");
    super(`RPC validation failed for "${method}": ${summary}`);
    this.name = "RpcValidationError";
    this.method = method;
    this.issues = issues;
  }
}

let strictOverride: boolean | null = null;

export const setStrictValidationOverride = (override: boolean | null): void => {
  strictOverride = override;
};

export const isStrictValidationEnv = (): boolean => {
  if (strictOverride !== null) {
    return strictOverride;
  }
  const metaEnv = (import.meta as unknown as { env?: Record<string, unknown> })?.env;
  if (metaEnv?.MODE === "test" || metaEnv?.DEV === true) {
    return true;
  }
  if (typeof process !== "undefined" && process.env) {
    if (process.env.VITEST === "true" || process.env.NODE_ENV === "test") {
      return true;
    }
    if (process.env.NODE_ENV && process.env.NODE_ENV !== "production") {
      return true;
    }
  }
  return false;
};

export async function invokeValidated<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  ...args: TArgs
): Promise<TReturn> {
  const fn = callable<TArgs, unknown>(method);
  const raw = await fn(...args);
  const parsed = v.safeParse(schema, raw);
  if (parsed.success) {
    return parsed.output;
  }
  if (isStrictValidationEnv()) {
    throw new RpcValidationError(method, parsed.issues);
  }
  console.warn(`[Deckify RPC] Validation warning for ${method}:`, parsed.issues);
  return raw as TReturn;
}

export async function invokeValidatedWithSignal<TArgs extends unknown[], TReturn>(
  method: string,
  schema: v.BaseSchema<unknown, TReturn, v.BaseIssue<unknown>>,
  signal: AbortSignal | undefined,
  ...args: TArgs
): Promise<TReturn> {
  return withAbortSignal(invokeValidated(method, schema, ...args), signal);
}

export const rpcClient = {
  getStatus: (): Promise<LegacyStatusResponse> =>
    invokeValidated<[], LegacyStatusResponse>(
      "get_status",
      StatusResponseSchema as unknown as v.BaseSchema<unknown, LegacyStatusResponse, v.BaseIssue<unknown>>,
    ),

  startLibrespot: (): Promise<StartEngineResult> =>
    invokeValidated<[], StartEngineResult>("start_librespot", StartEngineResultSchema),

  stopLibrespot: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("stop_librespot", RpcResultSchema),

  startOAuth: (mode: "local" | "qr" = "local"): Promise<StartOAuthResult> =>
    invokeValidated<[string], StartOAuthResult>("start_oauth", StartOAuthResultSchema, mode),

  getAuthStatus: (): Promise<AuthStatusResult> =>
    invokeValidated<[], AuthStatusResult>("get_auth_status", AuthStatusResultSchema),

  controlPlayback: (action: string, backend: string): Promise<RpcResult> =>
    invokeValidated<[string, string], RpcResult>("control_playback", RpcResultSchema, action, backend),

  setVolume: (volume: number): Promise<RpcResult> =>
    invokeValidated<[number], RpcResult>("set_volume", RpcResultSchema, volume),

  seekPlayback: (positionMs: number, backend: string): Promise<SeekResult> =>
    invokeValidated<[number, string], SeekResult>("seek_playback", SeekResultSchema, positionMs, backend),

  setShuffle: (state: boolean, backend: string): Promise<ShuffleResult> =>
    invokeValidated<[boolean, string], ShuffleResult>("set_shuffle", ShuffleResultSchema, state, backend),

  setRepeat: (state: string, backend: string): Promise<RepeatResult> =>
    invokeValidated<[string, string], RepeatResult>("set_repeat", RepeatResultSchema, state, backend),

  toggleLikeTrack: (trackId: string, like: boolean | null): Promise<ToggleLikeResult> =>
    invokeValidated<[string, boolean | null], ToggleLikeResult>("toggle_like_track", ToggleLikeResultSchema, trackId, like),

  getDevices: (): Promise<DevicesResult> =>
    invokeValidated<[], DevicesResult>("get_devices", DevicesResultSchema),

  transferPlayback: (deviceId: string): Promise<RpcResult> =>
    invokeValidated<[string], RpcResult>("transfer_playback", RpcResultSchema, deviceId),

  setSetting: (key: string, value: unknown): Promise<SettingMutationResult> =>
    invokeValidated<[string, unknown], SettingMutationResult>("set_setting", SettingMutationResultSchema, key, value),

  triggerDucking: (...args: [boolean, string?, number?]): Promise<DuckingMutationResult> =>
    invokeValidated<[boolean, string?, number?], DuckingMutationResult>(
      "trigger_ducking",
      DuckingMutationResultSchema,
      ...args,
    ),

  getDuckingState: (): Promise<DuckingState> =>
    invokeValidated<[], DuckingState>("get_ducking_state", DuckingStateSchema),

  handleAppLifetimeEvent: (appId: number, running: boolean): Promise<RpcResult> =>
    invokeValidated<[number, boolean], RpcResult>("handle_app_lifetime_event", RpcResultSchema, appId, running),

  bindCurrentMusicToGame: (...args: [number, string?]): Promise<RpcResult> =>
    invokeValidated<[number, string?], RpcResult>("bind_current_music_to_game", RpcResultSchema, ...args),

  quickPlayPinned: (uri: string, type: string): Promise<RpcResult> =>
    invokeValidated<[string, string], RpcResult>("quick_play_pinned", RpcResultSchema, uri, type),

  getQueue: (): Promise<QueueResult> =>
    invokeValidated<[], QueueResult>("get_queue", QueueResultSchema),

  getLyrics: (
    ...args: [string, string, number, number?, string?, boolean?]
  ): Promise<LyricsResult> =>
    invokeValidated<[string, string, number, number?, string?, boolean?], LyricsResult>(
      "get_lyrics",
      LyricsResultSchema,
      ...args,
    ),

  getTrackLyricsOffset: (trackId: string): Promise<LyricsOffsetResult> =>
    invokeValidated<[string], LyricsOffsetResult>("get_track_lyrics_offset", LyricsOffsetResultSchema, trackId),

  restoreBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("restore_bookmark", RpcResultSchema),

  dismissBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("dismiss_bookmark", RpcResultSchema),

  setPlaybackSpeed: (speed: number): Promise<PlaybackSpeedResult> =>
    invokeValidated<[number], PlaybackSpeedResult>("set_playback_speed", PlaybackSpeedResultSchema, speed),

  setTravelMode: (...args: [boolean, boolean?, boolean?]): Promise<TravelModeResult> =>
    invokeValidated<[boolean, boolean?, boolean?], TravelModeResult>(
      "set_travel_mode",
      TravelModeResultSchema,
      ...args,
    ),

  getFeatureStatuses: (): Promise<FeatureStatusesResult> =>
    invokeValidated<[], FeatureStatusesResult>("get_feature_statuses", FeatureStatusesResultSchema),
};
