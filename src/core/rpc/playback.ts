import * as v from "valibot";
import type {
  JamGuest,
  SleepTimerStatus,
  SpotifyDevice as LegacySpotifyDevice,
  StatusResponse as LegacyStatusResponse,
  TrackItem,
} from "../../contracts/types";
import type {
  DevicesResult,
  GenericOkResult,
  JamStatusResult,
  MprisStatusResult,
  PlaybackSpeedResult,
  QueueResult,
  RepeatResult,
  RpcResult,
  SeekResult,
  ShuffleResult,
  StartEngineResult,
  TvContextResult,
} from "../../contracts/rpc";
import {
  DevicesResultSchema,
  GenericOkResultSchema,
  JamStatusResultSchema,
  MprisStatusResultSchema,
  PlaybackSpeedResultSchema,
  QueueResultSchema,
  RepeatResultSchema,
  RpcResultSchema,
  SeekResultSchema,
  ShuffleResultSchema,
  StartEngineResultSchema,
  StatusResponseSchema,
  TvContextResultSchema,
} from "../../contracts/validators";
import { invokeValidated } from "./base";

const asSchema = <T>(schema: v.BaseSchema<unknown, unknown, v.BaseIssue<unknown>>) =>
  schema as unknown as v.BaseSchema<unknown, T, v.BaseIssue<unknown>>;

export const playbackRpc = {
  getStatus: (): Promise<LegacyStatusResponse> =>
    invokeValidated<[], LegacyStatusResponse>(
      "get_status",
      asSchema<LegacyStatusResponse>(StatusResponseSchema),
    ),

  startLibrespot: (): Promise<StartEngineResult> =>
    invokeValidated<[], StartEngineResult>("start_librespot", StartEngineResultSchema),

  stopLibrespot: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("stop_librespot", RpcResultSchema),

  startSpotifyClient: (): Promise<GenericOkResult> =>
    invokeValidated<[], GenericOkResult>("start_spotify_client", GenericOkResultSchema),

  stopSpotifyClient: (): Promise<GenericOkResult> =>
    invokeValidated<[], GenericOkResult>("stop_spotify_client", GenericOkResultSchema),

  controlPlayback: (action: string, deviceId: string): Promise<RpcResult> =>
    invokeValidated<[string, string], RpcResult>("control_playback", RpcResultSchema, action, deviceId),

  setVolume: (volumePercent: number): Promise<RpcResult> =>
    invokeValidated<[number], RpcResult>("set_volume", RpcResultSchema, volumePercent),

  seekPlayback: (positionMs: number, deviceId: string): Promise<SeekResult> =>
    invokeValidated<[number, string], SeekResult>("seek_playback", SeekResultSchema, positionMs, deviceId),

  setShuffle: (state: boolean, deviceId: string): Promise<ShuffleResult> =>
    invokeValidated<[boolean, string], ShuffleResult>("set_shuffle", ShuffleResultSchema, state, deviceId),

  setRepeat: (state: string, deviceId: string): Promise<RepeatResult> =>
    invokeValidated<[string, string], RepeatResult>("set_repeat", RepeatResultSchema, state, deviceId),

  getDevices: (): Promise<DevicesResult> =>
    invokeValidated<[], DevicesResult>("get_devices", DevicesResultSchema),

  transferPlayback: (deviceId: string): Promise<RpcResult> =>
    invokeValidated<[string], RpcResult>("transfer_playback", RpcResultSchema, deviceId),

  pullPlaybackToDeck: (): Promise<GenericOkResult & { device?: LegacySpotifyDevice }> =>
    invokeValidated<[], GenericOkResult & { device?: LegacySpotifyDevice }>(
      "pull_playback_to_deck",
      asSchema<GenericOkResult & { device?: LegacySpotifyDevice }>(GenericOkResultSchema),
    ),

  setDeviceVolume: (
    deviceId: string,
    volumePercent: number,
  ): Promise<GenericOkResult & { volume_percent?: number }> =>
    invokeValidated<[string, number], GenericOkResult & { volume_percent?: number }>(
      "set_device_volume",
      asSchema<GenericOkResult & { volume_percent?: number }>(GenericOkResultSchema),
      deviceId,
      volumePercent,
    ),

  quickPlayPinned: (uri: string, itemType: string): Promise<RpcResult> =>
    invokeValidated<[string, string], RpcResult>("quick_play_pinned", RpcResultSchema, uri, itemType),

  getQueue: (): Promise<QueueResult> =>
    invokeValidated<[], QueueResult>("get_queue", QueueResultSchema),

  addToQueue: (uri: string, deviceId: string): Promise<GenericOkResult> =>
    invokeValidated<[string, string], GenericOkResult>(
      "add_to_queue",
      GenericOkResultSchema,
      uri,
      deviceId,
    ),

  reorderQueueTrack: (
    fromIndex: number,
    toIndex: number,
    trackUid: string = "",
    upcomingTracks?: TrackItem[],
  ): Promise<GenericOkResult> =>
    invokeValidated<[number, number, string, TrackItem[] | undefined], GenericOkResult>(
      "reorder_queue_track",
      GenericOkResultSchema,
      fromIndex,
      toIndex,
      trackUid,
      upcomingTracks,
    ),

  removeQueueTrack: (
    index: number,
    trackUri: string,
    trackUid: string,
    upcomingTracks: TrackItem[],
  ): Promise<GenericOkResult> =>
    invokeValidated<[number, string, string, TrackItem[]], GenericOkResult>(
      "remove_queue_track",
      GenericOkResultSchema,
      index,
      trackUri,
      trackUid,
      upcomingTracks,
    ),

  clearQueue: (): Promise<GenericOkResult> =>
    invokeValidated<[], GenericOkResult>("clear_queue", GenericOkResultSchema),

  playTracks: (
    contextUri: string | null,
    offsetUri: string | null,
    uris: string[] | null,
    position: number,
    positionMs?: number | null,
  ): Promise<GenericOkResult> =>
    positionMs !== undefined
      ? invokeValidated<
          [string | null, string | null, string[] | null, number, number | null],
          GenericOkResult
        >(
          "play_tracks",
          GenericOkResultSchema,
          contextUri,
          offsetUri,
          uris,
          position,
          positionMs,
        )
      : invokeValidated<
          [string | null, string | null, string[] | null, number],
          GenericOkResult
        >(
          "play_tracks",
          GenericOkResultSchema,
          contextUri,
          offsetUri,
          uris,
          position,
        ),

  startRadio: (
    ...args: [seedType: string, seedId: string, seedUri?: string, seedName?: string, artistName?: string]
  ): Promise<GenericOkResult & { count?: number }> =>
    invokeValidated<
      [string, string, string?, string?, string?],
      GenericOkResult & { count?: number }
    >(
      "start_radio",
      asSchema<GenericOkResult & { count?: number }>(GenericOkResultSchema),
      ...args,
    ),

  playAiDj: (
    uri?: string,
  ): Promise<GenericOkResult & { requires_spotify_client?: boolean }> =>
    uri !== undefined
      ? invokeValidated<[string], GenericOkResult & { requires_spotify_client?: boolean }>(
          "play_ai_dj",
          asSchema<GenericOkResult & { requires_spotify_client?: boolean }>(GenericOkResultSchema),
          uri,
        )
      : invokeValidated<[], GenericOkResult & { requires_spotify_client?: boolean }>(
          "play_ai_dj",
          asSchema<GenericOkResult & { requires_spotify_client?: boolean }>(GenericOkResultSchema),
        ),

  restoreBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("restore_bookmark", RpcResultSchema),

  dismissBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("dismiss_bookmark", RpcResultSchema),

  setPlaybackSpeed: (speed: number): Promise<PlaybackSpeedResult> =>
    invokeValidated<[number], PlaybackSpeedResult>("set_playback_speed", PlaybackSpeedResultSchema, speed),

  startSpotifyJam: (): Promise<JamStatusResult & { guests?: JamGuest[] }> =>
    invokeValidated<[], JamStatusResult & { guests?: JamGuest[] }>(
      "start_spotify_jam",
      asSchema<JamStatusResult & { guests?: JamGuest[] }>(JamStatusResultSchema),
    ),

  getJamStatus: (): Promise<JamStatusResult & { guests?: JamGuest[] }> =>
    invokeValidated<[], JamStatusResult & { guests?: JamGuest[] }>(
      "get_jam_status",
      asSchema<JamStatusResult & { guests?: JamGuest[] }>(JamStatusResultSchema),
    ),

  endSpotifyJam: (): Promise<GenericOkResult> =>
    invokeValidated<[], GenericOkResult>("end_spotify_jam", GenericOkResultSchema),

  setTvModeActive: (active: boolean): Promise<GenericOkResult> =>
    invokeValidated<[boolean], GenericOkResult>("set_tv_mode_active", GenericOkResultSchema, active),

  getTvContext: (): Promise<TvContextResult> =>
    invokeValidated<[], TvContextResult>("get_tv_context", TvContextResultSchema),

  getMprisStatus: (): Promise<MprisStatusResult> =>
    invokeValidated<[], MprisStatusResult>("get_mpris_status", MprisStatusResultSchema),

  setSleepTimer: (
    minutes: number | null,
    shutdownOnFinish: boolean = false,
    endOfTrack: boolean = false,
  ): Promise<GenericOkResult & { sleep_timer?: SleepTimerStatus }> =>
    invokeValidated<
      [number | null, boolean, boolean],
      GenericOkResult & { sleep_timer?: SleepTimerStatus }
    >(
      "set_sleep_timer",
      asSchema<GenericOkResult & { sleep_timer?: SleepTimerStatus }>(GenericOkResultSchema),
      minutes,
      shutdownOnFinish,
      endOfTrack,
    ),
};
