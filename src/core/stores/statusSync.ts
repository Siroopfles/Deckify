import { useEffect } from "react";
import * as deckyApi from "@decky/api";
import type {
  EngineSettings,
  FsmState,
  PlaybackState,
  StatusResponse,
  TrackMeta,
} from "../../contracts/types";
import { rpcClient } from "../rpcClient";
import { playbackStore, setPlaybackStatus, updatePlaybackState } from "./playbackStore";
import { patchSettings } from "./settingsStore";

export const POLL_PLAYING_MS = 2000;
export const POLL_IDLE_MS = 5000;

const VALID_FSM_STATES: ReadonlySet<string> = new Set([
  "idle",
  "connecting",
  "buffering",
  "playing",
  "paused",
  "reconnecting",
  "offline",
  "error",
]);

interface DeckyEventBridge {
  addEventListener?: (ev: string, cb: (payload: unknown) => void) => unknown;
  removeEventListener?: (ev: string, token: unknown) => void;
}

type StatusSeqCarrier = {
  seq?: number | null;
  boot_id?: string | null;
} | null;

let refCount = 0;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let inFlight = false;
let requestGen = 0;
let ecoPaused = false;
let cleanupListeners: (() => void) | null = null;
let statusFetcher: (() => Promise<StatusResponse | null>) | null = null;
const pollTickListeners = new Set<() => void>();

export function setStatusFetcher(fn: (() => Promise<StatusResponse | null>) | null): void {
  statusFetcher = fn;
}

export function subscribeStatusPollTick(cb: () => void): () => void {
  pollTickListeners.add(cb);
  return () => {
    pollTickListeners.delete(cb);
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function isDocumentHidden(): boolean {
  return typeof document !== "undefined" && Boolean(document.hidden);
}

export function shouldAcceptStatusSeq(
  prev: StatusSeqCarrier,
  incomingSeq?: number | null,
  incomingBootId?: string | null,
): boolean {
  if (incomingBootId && prev?.boot_id && incomingBootId !== prev.boot_id) {
    return true;
  }
  if (typeof incomingSeq === "number" && typeof prev?.seq === "number" && incomingSeq < prev.seq) {
    return false;
  }
  return true;
}

function createBaseStatus(): StatusResponse {
  return {
    state: "idle",
    seq: 0,
    device_scope: "local",
    authenticated: true,
    librespot_running: true,
    play_state: null,
    track: null,
    position_ms: 0,
    is_playing: false,
    volume: null,
  };
}

function getCurrentStatus(): StatusResponse | null {
  return (playbackStore.getSnapshot().status as StatusResponse | null) ?? null;
}

const VALID_REPEAT_MODES = new Set(["off", "track", "context"]);

function patchPlaybackFlags(
  patch: { shuffle?: boolean; repeatMode?: "off" | "track" | "context"; isLiked?: boolean | null },
  next: StatusResponse,
  prevSnap: ReturnType<typeof playbackStore.getSnapshot>,
): void {
  if (typeof next.shuffle_state === "boolean" && next.shuffle_state !== prevSnap.shuffle) {
    patch.shuffle = next.shuffle_state;
  }
  if (next.repeat_state && VALID_REPEAT_MODES.has(next.repeat_state) && next.repeat_state !== prevSnap.repeatMode) {
    patch.repeatMode = next.repeat_state;
  }
  if (typeof next.is_liked === "boolean" && next.is_liked !== prevSnap.isLiked) {
    patch.isLiked = next.is_liked;
  }
}

function buildPlaybackPatch(
  next: StatusResponse,
  prevSnap: ReturnType<typeof playbackStore.getSnapshot>,
) {
  const patch: {
    durationMs?: number;
    volumePercent?: number;
    shuffle?: boolean;
    repeatMode?: "off" | "track" | "context";
    isLiked?: boolean | null;
  } = {};
  const dur = next.duration_ms || next.track?.duration_ms || next.track_meta?.duration_ms;
  if (typeof dur === "number" && dur > 0 && dur !== prevSnap.durationMs) patch.durationMs = dur;
  if (typeof next.volume === "number") {
    const clamped = Math.max(0, Math.min(100, Math.round(next.volume)));
    if (clamped !== prevSnap.volumePercent) patch.volumePercent = clamped;
  }
  patchPlaybackFlags(patch, next, prevSnap);
  return patch;
}

function commitStatusToStore(next: StatusResponse): void {
  const prevSnap = playbackStore.getSnapshot();
  setPlaybackStatus(next as unknown as PlaybackState);
  const patch = buildPlaybackPatch(next, prevSnap);
  if (Object.keys(patch).length > 0) {
    updatePlaybackState(patch);
  }
}

function applyFullStatus(raw: Record<string, unknown>): boolean {
  const incomingSeq = typeof raw.seq === "number" ? raw.seq : undefined;
  const incomingBootId = typeof raw.boot_id === "string" ? raw.boot_id : undefined;
  const prev = getCurrentStatus();
  if (!shouldAcceptStatusSeq(prev, incomingSeq, incomingBootId)) {
    return false;
  }
  const merged = { ...(prev ?? createBaseStatus()), ...raw } as StatusResponse;
  commitStatusToStore(merged);
  if (isPlainObject(raw.settings)) {
    patchSettings(raw.settings as Partial<EngineSettings>);
  }
  if (isPlainObject(raw.eco_status) && typeof raw.eco_status.engine_sleeping === "boolean") {
    ecoPaused = Boolean(raw.eco_status.engine_sleeping);
  }
  return true;
}

function applyLibrespotTransition(next: StatusResponse, ev: Record<string, unknown>): void {
  if (ev.event === "playing" || ev.event === "started") {
    next.is_playing = true;
    next.play_state = "playing";
    if (!ev.state) next.state = "playing";
  } else if (ev.event === "paused") {
    next.is_playing = false;
    next.play_state = "paused";
    if (!ev.state) next.state = "paused";
  } else if (ev.event === "stopped" || ev.event === "session_disconnected") {
    next.is_playing = false;
    next.play_state = null;
    if (!ev.state) next.state = "idle";
  }
}

function applyLibrespotMetrics(next: StatusResponse, ev: Record<string, unknown>): void {
  if (typeof ev.position_ms === "number") next.position_ms = ev.position_ms;
  if (typeof ev.duration_ms === "number") next.duration_ms = ev.duration_ms;
  if (typeof ev.volume === "number") next.volume = ev.volume;
  if (typeof ev.track_id === "string" && ev.track_id && next.track) {
    next.track = { ...next.track, track_id: ev.track_id, id: ev.track_id };
  }
}

function applyLibrespotEventPayload(ev: Record<string, unknown>): void {
  const prev = getCurrentStatus();
  const incomingSeq = typeof ev.seq === "number" ? ev.seq : undefined;
  const incomingBootId = typeof ev.boot_id === "string" ? ev.boot_id : undefined;
  if (!shouldAcceptStatusSeq(prev, incomingSeq, incomingBootId)) {
    return;
  }
  const next: StatusResponse = { ...(prev ?? createBaseStatus()) };
  if (typeof incomingSeq === "number") next.seq = incomingSeq;
  if (incomingBootId) next.boot_id = incomingBootId;
  if (typeof ev.state === "string" && VALID_FSM_STATES.has(ev.state)) {
    next.state = ev.state as FsmState;
  }
  if (ev.device_scope === "local" || ev.device_scope === "remote") next.device_scope = ev.device_scope;
  if (typeof ev.error_message === "string" || ev.error_message === null) next.error_message = ev.error_message;
  applyLibrespotTransition(next, ev);
  applyLibrespotMetrics(next, ev);
  commitStatusToStore(next);
  reschedulePoll();
}

function applyTrackMetadataPayload(meta: Record<string, unknown>): void {
  const prev = getCurrentStatus() ?? createBaseStatus();
  const trackMeta = meta as unknown as TrackMeta;
  const next: StatusResponse = {
    ...prev,
    track: trackMeta,
    track_meta: trackMeta,
    duration_ms:
      typeof trackMeta.duration_ms === "number" && trackMeta.duration_ms > 0
        ? trackMeta.duration_ms
        : prev.duration_ms,
    ...(typeof meta.is_liked === "boolean" ? { is_liked: meta.is_liked } : {}),
  };
  commitStatusToStore(next);
}

function clearPollTimer(): void {
  if (pollTimer !== null) {
    clearTimeout(pollTimer);
    pollTimer = null;
  }
}

function reschedulePoll(): void {
  clearPollTimer();
  if (refCount <= 0 || isDocumentHidden() || ecoPaused) {
    return;
  }
  const delay = playbackStore.getSnapshot().isPlaying ? POLL_PLAYING_MS : POLL_IDLE_MS;
  pollTimer = setTimeout(() => {
    pollTimer = null;
    if (refCount <= 0 || isDocumentHidden() || ecoPaused) return;
    void refreshStatusNow();
  }, delay);
}

export async function refreshStatusNow(): Promise<StatusResponse | null> {
  if (inFlight) return null;
  inFlight = true;
  const gen = ++requestGen;
  try {
    const fetchFn = statusFetcher ?? rpcClient.getStatus;
    const res = await fetchFn();
    if (!res || gen !== requestGen || refCount <= 0) {
      return null;
    }
    if (isPlainObject(res)) {
      const accepted = applyFullStatus(res as unknown as Record<string, unknown>);
      for (const cb of Array.from(pollTickListeners)) cb();
      return accepted ? getCurrentStatus() : null;
    }
    return null;
  } catch {
    return null;
  } finally {
    inFlight = false;
    reschedulePoll();
  }
}

function attachListeners(): () => void {
  const api = deckyApi as unknown as DeckyEventBridge;
  const sub = typeof api.addEventListener === "function" ? api.addEventListener : null;
  const unsub = typeof api.removeEventListener === "function" ? api.removeEventListener : null;
  const tokens: Array<{ ev: string; token: unknown }> = [];

  const register = (ev: string, cb: (payload: unknown) => void) => {
    if (!sub) return;
    const token = sub(ev, cb);
    if (token !== null && token !== undefined) {
      tokens.push({ ev, token });
    }
  };

  register("playback_status_changed", (payload) => {
    if (!isPlainObject(payload)) return;
    if (applyFullStatus(payload)) {
      reschedulePoll();
    }
  });

  register("librespot_event", (payload) => {
    if (!isPlainObject(payload)) return;
    applyLibrespotEventPayload(payload);
  });

  register("track_metadata", (payload) => {
    if (!isPlainObject(payload)) return;
    applyTrackMetadataPayload(payload);
  });

  register("settings_changed", (payload) => {
    if (!isPlainObject(payload)) return;
    patchSettings(payload as Partial<EngineSettings>);
  });

  register("playback_speed_changed", (payload) => {
    if (!isPlainObject(payload) || typeof payload.speed !== "number") return;
    const prev = getCurrentStatus() ?? createBaseStatus();
    commitStatusToStore({ ...prev, playback_speed: payload.speed });
  });

  register("ai_dj_state", (payload) => {
    if (!isPlainObject(payload)) return;
    const next: StatusResponse = { ...(getCurrentStatus() ?? createBaseStatus()) };
    if (typeof payload.ai_dj_active === "boolean") next.ai_dj_active = payload.ai_dj_active;
    if (typeof payload.ai_dj_speaking === "boolean") next.ai_dj_speaking = payload.ai_dj_speaking;
    if (typeof payload.context_uri === "string") next.context_uri = payload.context_uri;
    commitStatusToStore(next);
  });

  register("eco_status_changed", (payload) => {
    if (!isPlainObject(payload)) return;
    const nextPaused = Boolean(
      payload.animations_suspended ||
      payload.status === "on_battery_active" ||
      payload.engine_sleeping,
    );
    ecoPaused = nextPaused;
    if (nextPaused) {
      clearPollTimer();
    } else {
      reschedulePoll();
    }
  });

  const handleVisibilityChange = () => {
    if (refCount <= 0) return;
    if (isDocumentHidden()) {
      clearPollTimer();
    } else if (!ecoPaused) {
      void refreshStatusNow();
    }
  };

  /* v8 ignore start -- SSR/non-browser document guard */
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  /* v8 ignore stop -- end SSR/non-browser document guard */

  return () => {
    if (unsub) {
      for (const { ev, token } of tokens) {
        unsub(ev, token);
      }
    }
    /* v8 ignore start -- SSR/non-browser document guard */
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    /* v8 ignore stop -- end SSR/non-browser document guard */
  };
}

export function acquireStatusSync(): () => void {
  let released = false;
  refCount += 1;
  if (refCount === 1) {
    cleanupListeners = attachListeners();
    void refreshStatusNow();
  }
  return () => {
    if (released) return;
    released = true;
    refCount = Math.max(0, refCount - 1);
    if (refCount === 0) {
      requestGen += 1;
      clearPollTimer();
      cleanupListeners?.();
      cleanupListeners = null;
    }
  };
}

export function useStatusSync(): { refreshStatus: () => Promise<StatusResponse | null> } {
  useEffect(() => acquireStatusSync(), []);
  return { refreshStatus: refreshStatusNow };
}

export function resetStatusSyncForTest(): void {
  refCount = 0;
  requestGen += 1;
  inFlight = false;
  ecoPaused = false;
  statusFetcher = null;
  pollTickListeners.clear();
  clearPollTimer();
  cleanupListeners?.();
  cleanupListeners = null;
}
