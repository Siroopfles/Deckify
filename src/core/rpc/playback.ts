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
import { invokeOk, invokeValidated } from "./base";

export const playbackRpc = {
  getStatus: (): Promise<LegacyStatusResponse> =>
    invokeValidated<[], LegacyStatusResponse>(
      "get_status",
      StatusResponseSchema as unknown as v.BaseSchema<unknown, LegacyStatusResponse, v.BaseIssue<unknown>>,
    ),

  startLibrespot: (): Promise<StartEngineResult> =>
    invokeValidated<[], StartEngineResult>("start_librespot", StartEngineResultSchema),

  stopLibrespot: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("stop_librespot", RpcResultSchema),

  startSpotifyClient: (): Promise<GenericOkResult> =>
    invokeOk("start_spotify_client"),

  stopSpotifyClient: (): Promise<GenericOkResult> =>
    invokeOk("stop_spotify_client"),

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

  getDevices: (): Promise<DevicesResult> =>
    invokeValidated<[], DevicesResult>("get_devices", DevicesResultSchema),

  transferPlayback: (deviceId: string): Promise<RpcResult> =>
    invokeValidated<[string], RpcResult>("transfer_playback", RpcResultSchema, deviceId),

  pullPlaybackToDeck: (): Promise<GenericOkResult & { device?: LegacySpotifyDevice }> =>
    invokeOk("pull_playback_to_deck"),

  setDeviceVolume: (
    deviceId: string,
    volumePercent: number,
  ): Promise<GenericOkResult & { volume_percent?: number }> =>
    invokeOk("set_device_volume", deviceId, volumePercent),

  quickPlayPinned: (uri: string, type: string): Promise<RpcResult> =>
    invokeValidated<[string, string], RpcResult>("quick_play_pinned", RpcResultSchema, uri, type),

  getQueue: (): Promise<QueueResult> =>
    invokeValidated<[], QueueResult>("get_queue", QueueResultSchema),

  addToQueue: (uri: string, backend: string): Promise<GenericOkResult> =>
    invokeOk("add_to_queue", uri, backend),

  reorderQueueTrack: (
    fromIndex: number,
    toIndex: number,
    trackUid: string = "",
    upcomingTracks?: TrackItem[],
  ): Promise<GenericOkResult> =>
    invokeOk("reorder_queue_track", fromIndex, toIndex, trackUid, upcomingTracks),

  removeQueueTrack: (
    index: number,
    uri: string,
    backend: string,
    tracks: TrackItem[],
  ): Promise<GenericOkResult> =>
    invokeOk("remove_queue_track", index, uri, backend, tracks),

  clearQueue: (): Promise<GenericOkResult> =>
    invokeOk("clear_queue"),

  playTracks: (
    contextUri: string | null,
    trackUri: string | null,
    uris: string[] | null,
    offset: number,
  ): Promise<GenericOkResult> =>
    invokeOk("play_tracks", contextUri, trackUri, uris, offset),

  startRadio: (
    ...args: [seedType: string, seedId: string, seedUri?: string, seedName?: string, artistName?: string]
  ): Promise<GenericOkResult & { count?: number }> =>
    invokeOk("start_radio", ...args),

  playAiDj: (
    deviceId?: string,
  ): Promise<GenericOkResult & { requires_spotify_client?: boolean }> =>
    deviceId !== undefined ? invokeOk("play_ai_dj", deviceId) : invokeOk("play_ai_dj"),

  restoreBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("restore_bookmark", RpcResultSchema),

  dismissBookmark: (): Promise<RpcResult> =>
    invokeValidated<[], RpcResult>("dismiss_bookmark", RpcResultSchema),

  setPlaybackSpeed: (speed: number): Promise<PlaybackSpeedResult> =>
    invokeValidated<[number], PlaybackSpeedResult>("set_playback_speed", PlaybackSpeedResultSchema, speed),

  startSpotifyJam: (): Promise<JamStatusResult & { guests?: JamGuest[] }> =>
    invokeValidated<[], JamStatusResult & { guests?: JamGuest[] }>(
      "start_spotify_jam",
      JamStatusResultSchema as unknown as v.BaseSchema<
        unknown,
        JamStatusResult & { guests?: JamGuest[] },
        v.BaseIssue<unknown>
      >,
    ),

  getJamStatus: (): Promise<JamStatusResult & { guests?: JamGuest[] }> =>
    invokeValidated<[], JamStatusResult & { guests?: JamGuest[] }>(
      "get_jam_status",
      JamStatusResultSchema as unknown as v.BaseSchema<
        unknown,
        JamStatusResult & { guests?: JamGuest[] },
        v.BaseIssue<unknown>
      >,
    ),

  endSpotifyJam: (): Promise<GenericOkResult> =>
    invokeOk("end_spotify_jam"),

  setTvModeActive: (active: boolean): Promise<GenericOkResult> =>
    invokeOk("set_tv_mode_active", active),

  getTvContext: (): Promise<TvContextResult> =>
    invokeValidated<[], TvContextResult>("get_tv_context", TvContextResultSchema),

  getMprisStatus: (): Promise<MprisStatusResult> =>
    invokeValidated<[], MprisStatusResult>("get_mpris_status", MprisStatusResultSchema),

  setSleepTimer: (
    minutes: number | null,
    shutdownOnFinish: boolean = false,
    endOfTrack: boolean = false,
  ): Promise<GenericOkResult & { sleep_timer?: SleepTimerStatus }> =>
    invokeOk("set_sleep_timer", minutes, shutdownOnFinish, endOfTrack),
};
