import type {
  AudioStreamInfo,
  EcoStatusInfo,
  EngineSettings,
  FsmState,
  ResilienceStatusInfo,
  SpotifyDevice,
  StatusResponse,
  TrackMeta,
} from "../../contracts/types";
import { syncRuntimeStatus } from "../../core/pluginRuntime";
import { deriveFsmState } from "../../shared/hooks/usePlaybackStatus";

export interface DuckingPayload {
  is_ducked?: boolean;
  has_game_override?: boolean;
  effective_volume?: number;
}

export interface SoundtrackPromptPayload {
  app_name?: string;
}

export interface DockAudioPayload {
  toast_enabled?: boolean;
  sink_label?: string;
  sink?: string;
  action?: string;
}

export interface LibrespotEventPayload {
  event?: string;
  position_ms?: number;
  duration_ms?: number;
  volume?: number;
}

export interface SessionRestoredPayload {
  toast_enabled?: boolean;
  track_name?: string;
  artist?: string;
}

export interface PlaybackSpeedPayload {
  speed?: number;
}

export interface TravelModePayload {
  travel_mode_enabled?: boolean;
}

export interface OutboxCountsPayload {
  pending_count?: number;
  failed_count?: number;
}

export function getErrorMessage(err: unknown): string {
  return err instanceof Error ? err.message : String(err);
}

export interface StatusHandlers {
  setFsmState: (s: FsmState) => void;
  setFsmReason: (r: string | null) => void;
  setDeviceScope: (s: "local" | "remote") => void;
  setRemoteDeviceName: (n: string | null) => void;
  setRunning: (r: boolean) => void;
  setSettings: React.Dispatch<React.SetStateAction<EngineSettings>>;
  setTrackMeta: (t: TrackMeta | null) => void;
  setIsPlaying: (p: boolean) => void;
  setServerPositionMs: (ms: number) => void;
  setDurationMs: (ms: number) => void;
  setVolume: (v: number) => void;
  setShuffleState: (s: boolean) => void;
  setRepeatState: (r: "off" | "context" | "track") => void;
  setIsLiked: (l: boolean) => void;
  setContextUri: (u: string | null) => void;
  setAudioStreamInfo: (i: AudioStreamInfo | null) => void;
  setResilienceStatus: (r: ResilienceStatusInfo | null) => void;
  setEcoStatus: (e: EcoStatusInfo | null) => void;
  setPlaybackSpeed: (s: number) => void;
  setTravelModeEnabled: (t: boolean) => void;
  setActiveDeviceId: (id: string | null) => void;
}

function resolveTrackMeta(status: StatusResponse): TrackMeta | null | undefined {
  const track = status.track || status.track_meta;
  if (track) return track;
  return status.is_playing ? undefined : null;
}

export function applyPlaybackSnapshot(status: StatusResponse, h: StatusHandlers): void {
  h.setFsmState(deriveFsmState(status));
  h.setFsmReason(status.error_message ?? null);
  h.setDeviceScope(status.device_scope === "remote" ? "remote" : "local");
  h.setRemoteDeviceName(status.device_name ?? status.active_device?.name ?? null);
  syncRuntimeStatus(status);
  h.setRunning(Boolean(status.running || status.librespot_running || status.spotify_client_running));
  const nextTrack = resolveTrackMeta(status);
  if (nextTrack !== undefined) h.setTrackMeta(nextTrack);
  h.setIsPlaying(Boolean(status.is_playing));
  h.setServerPositionMs(status.position_ms || 0);
  h.setDurationMs(status.duration_ms || nextTrack?.duration_ms || 0);
  if (typeof status.volume === "number") h.setVolume(status.volume);
}

export function applyMetadataSnapshot(status: StatusResponse, h: StatusHandlers): void {
  if (status.settings) h.setSettings((prev) => ({ ...prev, ...status.settings }));
  h.setShuffleState(Boolean(status.shuffle_state));
  h.setRepeatState(status.repeat_state || "off");
  h.setIsLiked(Boolean(status.is_liked));
  h.setContextUri(status.context_uri ?? null);
  h.setAudioStreamInfo(status.audio_stream_info || null);
  if (status.resilience_status !== undefined) h.setResilienceStatus(status.resilience_status ?? null);
  if (status.eco_status !== undefined) h.setEcoStatus(status.eco_status ?? null);
  if (typeof status.playback_speed === "number") h.setPlaybackSpeed(status.playback_speed);
  if (typeof status.travel_mode_enabled === "boolean") h.setTravelModeEnabled(status.travel_mode_enabled);
  if (status.active_device?.id) {
    h.setActiveDeviceId(status.active_device.id);
  } else if (status.active_device === null) {
    h.setActiveDeviceId(null);
  }
}

export function applyStatusSnapshot(status: StatusResponse, h: StatusHandlers): void {
  applyPlaybackSnapshot(status, h);
  applyMetadataSnapshot(status, h);
}

export function findLocalDeckDevice(devices: SpotifyDevice[], targetName: string): SpotifyDevice | undefined {
  const normalizedTarget = targetName.trim().toLowerCase();
  return (
    (normalizedTarget
      ? devices.find((d) => d.name?.trim().toLowerCase() === normalizedTarget)
      : undefined) ||
    devices.find((d) => d.name?.trim().toLowerCase().includes("deck"))
  );
}
