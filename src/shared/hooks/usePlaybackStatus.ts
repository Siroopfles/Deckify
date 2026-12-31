import { type Dispatch, type SetStateAction, useCallback, useEffect, useRef, useState } from "react";
import { toaster } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import {
  playbackStore,
  refreshStatusNow,
  setPlaybackStatus,
  shouldAcceptStatusSeq,
  usePlaybackStore,
  useStatusSync,
} from "../../core/stores";
import type { DeviceScope, FsmState, PlaybackState, StatusResponse } from "../../contracts/types";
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
  return shouldAcceptStatusSeq(prev, incomingSeq, incomingBootId);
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

interface OptimisticIntentOverlay {
  patch: Partial<StatusResponse>;
  baseSeq?: number;
  baseBootId?: string | null;
  deadlineMs: number;
}

function useOptimisticIntentOverlay(
  storeStatus: StatusResponse | null,
  mountedRef: React.MutableRefObject<boolean>,
) {
  const [optimistic, setOptimistic] = useState<OptimisticIntentOverlay | null>(null);
  const intentTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearIntentProtection = useCallback(() => {
    if (intentTimerRef.current) {
      clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
    if (mountedRef.current) setOptimistic(null);
  }, [mountedRef]);

  useEffect(() => () => {
    if (intentTimerRef.current) {
      clearTimeout(intentTimerRef.current);
      intentTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!optimistic || !storeStatus) return;
    const bootChanged = Boolean(
      storeStatus.boot_id && optimistic.baseBootId && storeStatus.boot_id !== optimistic.baseBootId,
    );
    const seqAdvanced =
      typeof storeStatus.seq === "number" &&
      typeof optimistic.baseSeq === "number" &&
      storeStatus.seq > optimistic.baseSeq;
    if (bootChanged || seqAdvanced) clearIntentProtection();
  }, [clearIntentProtection, optimistic, storeStatus]);

  const beginOptimisticIntent = useCallback(
    (patch: Partial<StatusResponse>, windowMs = DEFAULT_INTENT_PROTECTION_MS) => {
      if (!mountedRef.current) return;
      if (intentTimerRef.current) clearTimeout(intentTimerRef.current);
      const prev = (playbackStore.getSnapshot().status as StatusResponse | null) ?? null;
      setOptimistic({ patch, baseSeq: prev?.seq, baseBootId: prev?.boot_id, deadlineMs: nowMs() + windowMs });
      intentTimerRef.current = setTimeout(() => {
        if (!mountedRef.current) return;
        intentTimerRef.current = null;
        if (playbackStore.getSnapshot().status !== null) setOptimistic(null);
      }, windowMs);
    },
    [mountedRef],
  );

  return { optimistic, beginOptimisticIntent };
}

export function usePlaybackStatus() {
  useStatusSync();
  const storeStatus = usePlaybackStore((s) => s.status as StatusResponse | null);
  const mountedRef = useRef<boolean>(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const { optimistic, beginOptimisticIntent } = useOptimisticIntentOverlay(storeStatus, mountedRef);

  const setStatus: Dispatch<SetStateAction<StatusResponse | null>> = useCallback((updater) => {
    if (!mountedRef.current) return;
    const prev = (playbackStore.getSnapshot().status as StatusResponse | null) ?? null;
    const next = typeof updater === "function" ? updater(prev) : updater;
    setPlaybackStatus(next as unknown as PlaybackState | null);
  }, []);

  const status: StatusResponse | null =
    optimistic && (nowMs() < optimistic.deadlineMs || storeStatus === null)
      ? { ...(storeStatus ?? createBaseStatus()), ...optimistic.patch }
      : storeStatus;

  const refreshStatus = useCallback(async () => {
    if (!mountedRef.current) return;
    await refreshStatusNow();
  }, []);

  const clock = usePlaybackClockController({ ...extractClockInputs(status), onSeekCommit: commitSeekWithToast });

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
