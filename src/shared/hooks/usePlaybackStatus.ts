import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import * as deckyApi from "@decky/api";
import { toaster } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { DeviceScope, FsmState, StatusResponse, TrackMeta } from "../../contracts/types";
import { DEFAULT_INTENT_PROTECTION_MS, usePlaybackClockController } from "./usePlaybackClock";
import { nowMs } from "../../core/time";

export const backendGetStatus = rpcClient.getStatus;
export const backendSeekPlayback = rpcClient.seekPlayback;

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

export function shouldAcceptSeq(
  prev: StatusResponse | null,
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

export function deriveFsmState(status: StatusResponse | null): FsmState {
  if (status?.state && VALID_FSM_STATES.has(status.state)) {
    return status.state;
  }
  if (status?.is_playing) return "playing";
  if (status?.play_state === "paused") return "paused";
  return "idle";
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

function applyLibrespotPlaybackEvent(
  next: StatusResponse,
  ev: Record<string, unknown>,
): void {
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
    /* v8 ignore start -- ev.state already set on stopped/disconnected event */
    if (!ev.state) next.state = "idle";
    /* v8 ignore stop -- end ev.state already set on stopped/disconnected event */
  }
  if (typeof ev.position_ms === "number") next.position_ms = ev.position_ms;
  if (typeof ev.duration_ms === "number") next.duration_ms = ev.duration_ms;
  if (typeof ev.volume === "number") next.volume = ev.volume;
  if (typeof ev.track_id === "string" && ev.track_id && next.track) {
    next.track = { ...next.track, track_id: ev.track_id, id: ev.track_id };
  }
}

function applyLibrespotEvent(
  prev: StatusResponse | null,
  ev: Record<string, unknown>
): StatusResponse {
  const incomingSeq = typeof ev.seq === "number" ? ev.seq : undefined;
  const incomingBootId = typeof ev.boot_id === "string" ? ev.boot_id : undefined;
  if (!shouldAcceptSeq(prev, incomingSeq, incomingBootId)) {
    /* v8 ignore start -- defensive fallback when stale event arrives before initial status */
    return prev ?? createBaseStatus();
    /* v8 ignore stop -- end defensive fallback when stale event arrives before initial status */
  }
  const next: StatusResponse = { ...(prev ?? createBaseStatus()) };
  if (typeof incomingSeq === "number") next.seq = incomingSeq;
  if (incomingBootId) next.boot_id = incomingBootId;
  if (typeof ev.state === "string" && VALID_FSM_STATES.has(ev.state)) {
    next.state = ev.state as FsmState;
  }
  if (ev.device_scope === "local" || ev.device_scope === "remote") {
    next.device_scope = ev.device_scope;
  }
  if (typeof ev.error_message === "string" || ev.error_message === null) {
    next.error_message = ev.error_message;
  }
  applyLibrespotPlaybackEvent(next, ev);
  return next;
}

function applyTrackMetadata(
  prev: StatusResponse | null,
  meta: Record<string, unknown>
): StatusResponse {
  const base = prev ?? createBaseStatus();
  const trackMeta = meta as unknown as TrackMeta;
  return {
    ...base,
    track: trackMeta,
    track_meta: trackMeta,
    duration_ms:
      typeof trackMeta.duration_ms === "number" && trackMeta.duration_ms > 0
        ? trackMeta.duration_ms
        : base.duration_ms,
    ...(typeof meta.is_liked === "boolean" ? { is_liked: meta.is_liked } : {}),
  };
}

async function commitSeekWithToast(targetMs: number): Promise<void> {
  try {
    const res = await backendSeekPlayback(targetMs, "");
    if (res && res.ok === false) {
      toaster.toast({
        title: "Deckify",
        body: "Playback seek failed — Spotify did not respond. Try again or check your active device.",
        duration: 3000,
      });
    }
  } catch {
    toaster.toast({
      title: "Deckify",
      body: "Playback seek failed — Spotify did not respond. Try again or check your active device.",
      duration: 3000,
    });
  }
}

type SetStatusFn = Dispatch<SetStateAction<StatusResponse | null>>;

function subscribeDeckyPlaybackEvents(setStatus: SetStatusFn): () => void {
  const api = deckyApi as unknown as {
    addEventListener?: (ev: string, cb: (payload: unknown) => void) => unknown;
    removeEventListener?: (ev: string, token: unknown) => void;
  };
  const subscribe = typeof api.addEventListener === "function" ? api.addEventListener : null;
  const unsubscribe = typeof api.removeEventListener === "function" ? api.removeEventListener : null;
  if (!subscribe) {
    return () => undefined;
  }

  const unsubLibre = subscribe("librespot_event", (ev) => {
    if (!ev || typeof ev !== "object") return;
    setStatus((prev) => applyLibrespotEvent(prev, ev as Record<string, unknown>));
  });

  const unsubMeta = subscribe("track_metadata", (meta) => {
    if (!meta || typeof meta !== "object") return;
    setStatus((prev) => applyTrackMetadata(prev, meta as Record<string, unknown>));
  });

  const unsubSpeed = subscribe("playback_speed_changed", (ev) => {
    if (!ev || typeof ev !== "object") return;
    const speed = (ev as Record<string, unknown>).speed;
    if (typeof speed !== "number") return;
    setStatus((prev) => ({ ...(prev ?? createBaseStatus()), playback_speed: speed }));
  });

  const unsubAiDj = subscribe("ai_dj_state", (ev) => {
    if (!ev || typeof ev !== "object") return;
    const payload = ev as Record<string, unknown>;
    setStatus((prev) => {
      const next: StatusResponse = { ...(prev ?? createBaseStatus()) };
      if (typeof payload.ai_dj_active === "boolean") {
        next.ai_dj_active = payload.ai_dj_active;
      }
      if (typeof payload.ai_dj_speaking === "boolean") {
        next.ai_dj_speaking = payload.ai_dj_speaking;
      }
      if (typeof payload.context_uri === "string") {
        next.context_uri = payload.context_uri;
      }
      return next;
    });
  });

  return () => {
    if (!unsubscribe) return;
    if (unsubLibre !== null) unsubscribe("librespot_event", unsubLibre);
    if (unsubMeta !== null) unsubscribe("track_metadata", unsubMeta);
    if (unsubSpeed !== null) unsubscribe("playback_speed_changed", unsubSpeed);
    if (unsubAiDj !== null) unsubscribe("ai_dj_state", unsubAiDj);
  };
}

function extractClockInputs(status: StatusResponse | null) {
  if (!status) {
    return {
      serverPositionMs: 0,
      isPlaying: false,
      durationMs: 0,
      trackId: undefined,
      playbackSpeed: 1.0,
    };
  }
  const track = status.track || status.track_meta;
  return {
    serverPositionMs: status.position_ms ?? 0,
    isPlaying: Boolean(status.is_playing),
    durationMs: status.duration_ms || track?.duration_ms || 0,
    trackId: track?.track_id || track?.id,
    playbackSpeed: status.playback_speed ?? 1.0,
  };
}

function mergePolledStatus(params: {
  prev: StatusResponse | null;
  incoming: StatusResponse;
  authoritativeRef: React.MutableRefObject<StatusResponse | null>;
  intentDeadlineRef: React.MutableRefObject<number>;
  clearIntentProtection: () => void;
}): StatusResponse | null {
  const { prev, incoming: s, authoritativeRef, intentDeadlineRef, clearIntentProtection } = params;
  if (!shouldAcceptSeq(prev, s.seq, s.boot_id)) return prev;
  const prevAuthSeq = authoritativeRef.current?.seq;
  const prevAuthBoot = authoritativeRef.current?.boot_id;
  authoritativeRef.current = s;
  const seqAdvanced =
    (typeof s.seq === "number" && typeof prevAuthSeq === "number" && s.seq > prevAuthSeq) ||
    Boolean(s.boot_id && prevAuthBoot && s.boot_id !== prevAuthBoot);
  if (nowMs() < intentDeadlineRef.current && !seqAdvanced && prev) {
    return {
      ...s,
      is_playing: prev.is_playing,
      play_state: prev.play_state,
      state: prev.state,
      position_ms: prev.position_ms,
    };
  }
  if (seqAdvanced) clearIntentProtection();
  return s;
}

function useOptimisticIntent(
  setStatus: React.Dispatch<React.SetStateAction<StatusResponse | null>>,
  authoritativeRef: React.MutableRefObject<StatusResponse | null>,
  mountedRef: React.MutableRefObject<boolean>,
) {
  const intentDeadlineRef = useRef<number>(0);
  const intentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearIntentProtection = useCallback(() => {
    intentDeadlineRef.current = 0;
    if (intentTimerRef.current) {
      clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
  }, []);
  const beginOptimisticIntent = useCallback(
    (patch: Partial<StatusResponse>, windowMs = DEFAULT_INTENT_PROTECTION_MS) => {
      clearIntentProtection();
      intentDeadlineRef.current = nowMs() + windowMs;
      setStatus((prev) => ({ ...(prev ?? createBaseStatus()), ...patch }));
      intentTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        intentDeadlineRef.current = 0;
        intentTimerRef.current = null;
        /* v8 ignore start -- no authoritative status recorded yet when timer expires */
        if (authoritativeRef.current) setStatus(authoritativeRef.current);
        /* v8 ignore stop -- end no authoritative status recorded yet when timer expires */
      }, windowMs);
    },
    [clearIntentProtection, setStatus, authoritativeRef, mountedRef],
  );
  return { intentDeadlineRef, clearIntentProtection, beginOptimisticIntent };
}

function usePlaybackStatusEvents(params: {
  mountedRef: { current: boolean };
  statusRef: { current: StatusResponse | null };
  authoritativeRef: { current: StatusResponse | null };
  pollGenRef: { current: number };
  refreshStatus: () => Promise<void>;
  clearIntentProtection: () => void;
  setStatus: (s: StatusResponse | null) => void;
}) {
  const { mountedRef, statusRef, authoritativeRef, pollGenRef, refreshStatus, clearIntentProtection, setStatus } = params;
  useEffect(() => {
    mountedRef.current = true;
    void refreshStatus();
    const id = setInterval(() => { void refreshStatus(); }, 1500);
    const cleanupEvents = subscribeDeckyPlaybackEvents((updater) => {
      if (!mountedRef.current) return;
      const prev = statusRef.current;
      /* v8 ignore start -- defensive support for non-function updater */
      const next = typeof updater === "function" ? updater(prev) : updater;
      /* v8 ignore stop -- end defensive support for non-function updater */
      /* v8 ignore start -- defensive guard when updater returns null */
      if (!next) return;
      /* v8 ignore stop -- end defensive guard when updater returns null */
      /* v8 ignore start -- ignore stale out-of-order event sequence */
      if (shouldAcceptSeq(authoritativeRef.current, next.seq, next.boot_id)) {
      /* v8 ignore stop -- end ignore stale out-of-order event sequence */
        authoritativeRef.current = next;
        const bootChanged = Boolean(next.boot_id && prev?.boot_id && next.boot_id !== prev.boot_id);
        const seqAdvanced =
          typeof next.seq === "number" && typeof prev?.seq === "number" && next.seq > prev.seq;
        if (bootChanged || seqAdvanced) clearIntentProtection();
      }
      statusRef.current = next;
      setStatus(next);
    });
    return () => {
      mountedRef.current = false;
      pollGenRef.current += 1;
      clearInterval(id);
      cleanupEvents();
      clearIntentProtection();
    };
  }, [authoritativeRef, clearIntentProtection, mountedRef, pollGenRef, refreshStatus, setStatus, statusRef]);
}

export function usePlaybackStatus() {
  const [status, setStatus] = useState<StatusResponse | null>(null);
  const authoritativeRef = useRef<StatusResponse | null>(null);
  const statusRef = useRef<StatusResponse | null>(null);
  statusRef.current = status;
  const mountedRef = useRef<boolean>(true);
  const inFlightRef = useRef<boolean>(false);
  const pollGenRef = useRef<number>(0);
  const { intentDeadlineRef, clearIntentProtection, beginOptimisticIntent } = useOptimisticIntent(
    setStatus,
    authoritativeRef,
    mountedRef,
  );

  const refreshStatus = useCallback(async () => {
    if (inFlightRef.current || !mountedRef.current) return;
    inFlightRef.current = true;
    const gen = ++pollGenRef.current;
    try {
      const s = await backendGetStatus();
      if (!s || !mountedRef.current || gen !== pollGenRef.current) return;
      const merged = mergePolledStatus({
        prev: statusRef.current,
        incoming: s,
        authoritativeRef,
        intentDeadlineRef,
        clearIntentProtection,
      });
      /* v8 ignore start -- skip state update when poll result is ignored */
      if (merged) {
      /* v8 ignore stop -- end skip state update when poll result is ignored */
        statusRef.current = merged;
        setStatus(merged);
      }
    } catch {
      /* ignore transient poll failures */
    } finally {
      inFlightRef.current = false;
    }
  }, [clearIntentProtection, intentDeadlineRef]);

  const clock = usePlaybackClockController({
    ...extractClockInputs(status),
    onSeekCommit: commitSeekWithToast,
  });

  usePlaybackStatusEvents({
    mountedRef, statusRef, authoritativeRef, pollGenRef,
    refreshStatus, clearIntentProtection, setStatus,
  });

  return {
    status,
    setStatus,
    currentPositionMs: clock.positionMs,
    refreshStatus,
    clock,
    fsmState: deriveFsmState(status) as FsmState,
    deviceScope: (status?.device_scope ?? "local") as DeviceScope,
    reason: (status?.error_message ?? null) as string | null,
    beginOptimisticIntent,
  };
}
