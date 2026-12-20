import type { PlaybackState, SpotifyDevice, TrackMeta } from "../../contracts/types";
import { createExternalStore, createStoreHook } from "./storeFactory";

export interface PlaybackStoreState {
  status: PlaybackState | null;
  currentTrack: TrackMeta | null;
  isPlaying: boolean;
  progressMs: number;
  durationMs: number;
  volumePercent: number;
  shuffle: boolean;
  repeatMode: "off" | "track" | "context";
  isLiked: boolean | null;
  activeDeviceId: string | null;
  devices: SpotifyDevice[];
  error: string | null;
  lastSyncedAt: number;
}

export const INITIAL_PLAYBACK_STATE: PlaybackStoreState = {
  status: null,
  currentTrack: null,
  isPlaying: false,
  progressMs: 0,
  durationMs: 0,
  volumePercent: 100,
  shuffle: false,
  repeatMode: "off",
  isLiked: null,
  activeDeviceId: null,
  devices: [],
  error: null,
  lastSyncedAt: 0,
};

export const playbackStore = createExternalStore<PlaybackStoreState>(INITIAL_PLAYBACK_STATE, {
  ignoreKeys: ["lastSyncedAt"],
});

export const usePlaybackStore = createStoreHook(playbackStore);

export function updatePlaybackState(patch: Partial<PlaybackStoreState>): void {
  playbackStore.setState(patch);
}

export function setPlaybackStatus(status: PlaybackState | null, syncedAt = Date.now()): void {
  if (!status) {
    playbackStore.setState({ status: null, isPlaying: false, lastSyncedAt: syncedAt });
    return;
  }
  const rawStatus = status as { track?: TrackMeta | null; is_playing?: boolean; position_ms?: number; progress_ms?: number };
  const activeTrack = rawStatus.track ?? null;
  const isPlaying = Boolean(rawStatus.is_playing ?? status.state === "playing");
  const posMs = typeof rawStatus.position_ms === "number" ? rawStatus.position_ms : rawStatus.progress_ms;
  playbackStore.setState({
    status,
    currentTrack: activeTrack ?? playbackStore.getSnapshot().currentTrack,
    isPlaying,
    progressMs: typeof posMs === "number" ? posMs : playbackStore.getSnapshot().progressMs,
    lastSyncedAt: syncedAt,
    error: null,
  });
}

export function setPlaybackVolume(volumePercent: number): void {
  const clamped = Math.max(0, Math.min(100, Math.round(volumePercent)));
  playbackStore.setState({ volumePercent: clamped });
}

export function setPlaybackDevices(devices: SpotifyDevice[], activeDeviceId?: string | null): void {
  const patch: Partial<PlaybackStoreState> = { devices };
  if (activeDeviceId !== undefined) {
    patch.activeDeviceId = activeDeviceId;
  }
  playbackStore.setState(patch);
}

export function resetPlaybackStoreForTest(): void {
  playbackStore.reset();
}
