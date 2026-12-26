import { type MutableRefObject, useCallback, useEffect, useRef, useState } from "react";
import { nowMs } from "../../core/time";

/**
 * Returns variable scrub step duration based on total track duration (D-03):
 * - < 5 minutes (< 300,000ms): 5,000ms (5s)
 * - 5 to 30 minutes (300,000ms to 1,800,000ms): 10,000ms (10s)
 * - > 30 minutes (> 1,800,000ms): 30,000ms (30s)
 */
export function getScrubStepMs(durationMs: number): number {
  if (durationMs < 5 * 60 * 1000) return 5000;
  if (durationMs <= 30 * 60 * 1000) return 10000;
  return 30000;
}

export const DEFAULT_INTENT_PROTECTION_MS = 1800;
export const MAX_CLOCK_DELTA_MS = 10000;

export interface PlaybackClockOptions {
  serverPositionMs: number;
  isPlaying: boolean;
  durationMs: number;
  trackId?: string | null;
  playbackSpeed?: number;
  driftThresholdMs?: number; // default: 1200ms (D-01)
  suppressServerWindowMs?: number; // default: 1800ms (aligned with backend 1.8s intent protection)
  debounceSeekMs?: number; // default: 220ms (D-04)
  tickIntervalMs?: number; // default: 250ms
  onSeekCommit?: (targetMs: number) => Promise<void> | void;
}

function normalizePlaybackSpeed(speed?: number): number {
  return typeof speed === "number" && Number.isFinite(speed) && speed > 0 ? speed : 1.0;
}

export interface UsePlaybackClockResult {
  positionMs: number;
  isScrubbing: boolean;
  scrubTo: (targetMs: number) => void;
  scrubDelta: (deltaMs: number) => void;
  seekImmediate: (targetMs: number) => void;
}

/**
 * Pure state controller for monotonic clock interpolation, drift gating,
 * debounced seek commits, and post-seek suppression.
 */
export class PlaybackClockController {
  private basePosition: number;
  private syncTime: number;
  private lastSampleTime: number;
  private isPlaying: boolean;
  private durationMs: number;
  private trackId?: string | null;
  private playbackSpeed: number;
  private driftThresholdMs: number;
  private suppressServerWindowMs: number;
  private debounceSeekMs: number;
  private tickIntervalMs: number;
  private onSeekCommit?: (targetMs: number) => Promise<void> | void;

  private isScrubbing = false;
  private scrubPosition = 0;
  private lastSeekTime: number | null = null;
  private seekTimer: ReturnType<typeof setTimeout> | null = null;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private activeTickIntervalMs: number | null = null;
  private listeners: Set<() => void> = new Set();

  constructor(options: PlaybackClockOptions) {
    this.basePosition = Math.max(0, options.serverPositionMs);
    this.syncTime = nowMs();
    this.lastSampleTime = this.syncTime;
    this.isPlaying = options.isPlaying;
    this.durationMs = options.durationMs;
    this.trackId = options.trackId;
    this.playbackSpeed = normalizePlaybackSpeed(options.playbackSpeed);
    this.driftThresholdMs = options.driftThresholdMs ?? 1200;
    this.suppressServerWindowMs = options.suppressServerWindowMs ?? DEFAULT_INTENT_PROTECTION_MS;
    this.debounceSeekMs = options.debounceSeekMs ?? 220;
    this.tickIntervalMs = options.tickIntervalMs ?? 250;
    this.onSeekCommit = options.onSeekCommit;

    this.startTicker();
  }

  public subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private notify(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private resetScrubState(now: number): void {
    if (this.seekTimer) {
      clearTimeout(this.seekTimer);
      this.seekTimer = null;
    }
    this.isScrubbing = false;
    this.scrubPosition = 0;
    this.lastSeekTime = null;
    this.syncTime = now;
    this.lastSampleTime = now;
  }

  public getInterpolatedPosition(now = nowMs()): number {
    const sampleGap = now - this.lastSampleTime;
    if (sampleGap > MAX_CLOCK_DELTA_MS) {
      // Suspend/resume detected: cap jump and reset pending scrub state.
      const wasScrubbing = this.isScrubbing;
      this.resetScrubState(now);
      if (wasScrubbing) {
        this.notify();
      }
      return this.durationMs > 0
        ? Math.min(this.durationMs, Math.max(0, this.basePosition))
        : Math.max(0, this.basePosition);
    }
    this.lastSampleTime = now;
    const elapsed = this.isPlaying
      ? Math.max(0, now - this.syncTime) * this.playbackSpeed
      : 0;
    const computed = this.basePosition + elapsed;
    if (this.durationMs > 0) {
      return Math.min(this.durationMs, Math.max(0, computed));
    }
    return Math.max(0, computed);
  }

  public get positionMs(): number {
    if (this.isScrubbing) {
      return this.scrubPosition;
    }
    return this.getInterpolatedPosition();
  }

  public get isCurrentlyScrubbing(): boolean {
    return this.isScrubbing;
  }

  private applyConfig(options: PlaybackClockOptions): boolean {
    this.onSeekCommit = options.onSeekCommit;
    this.durationMs = options.durationMs;
    this.driftThresholdMs = options.driftThresholdMs ?? 1200;
    this.suppressServerWindowMs = options.suppressServerWindowMs ?? DEFAULT_INTENT_PROTECTION_MS;
    this.debounceSeekMs = options.debounceSeekMs ?? 220;
    this.tickIntervalMs = options.tickIntervalMs ?? 250;
    const nextSpeed = normalizePlaybackSpeed(options.playbackSpeed);
    const speedChanged = Math.abs(nextSpeed - this.playbackSpeed) > 0.001;
    if (speedChanged) {
      if (!this.isScrubbing) {
        const now = nowMs();
        this.basePosition = this.getInterpolatedPosition(now);
        this.syncTime = now;
      }
      this.playbackSpeed = nextSpeed;
    }
    return speedChanged;
  }

  private handleSuppressionWindow(options: PlaybackClockOptions, now: number, playStateChanged: boolean, speedChanged: boolean): void {
    if (playStateChanged) {
      this.basePosition = this.getInterpolatedPosition(now);
      this.syncTime = now;
      this.lastSampleTime = now;
      this.isPlaying = options.isPlaying;
      this.syncTicker();
      this.notify();
    } else if (speedChanged) {
      this.notify();
    }
  }

  public updateOptions(options: PlaybackClockOptions): void {
    const now = nowMs();
    const speedChanged = this.applyConfig(options);

    const trackChanged = options.trackId !== this.trackId;
    const suspendJump = now - this.lastSampleTime > MAX_CLOCK_DELTA_MS;
    if (trackChanged || suspendJump) {
      this.resetScrubState(now);
      this.trackId = options.trackId;
      this.isPlaying = options.isPlaying;
      this.basePosition = Math.max(0, options.serverPositionMs);
      this.notify();
      this.startTicker();
      return;
    }

    // D-05: Post-seek suppression window applies only to positionMs, never swallowing isPlaying/trackId changes (SH-09)
    const playStateChanged = options.isPlaying !== this.isPlaying;
    if (this.lastSeekTime !== null && now - this.lastSeekTime < this.suppressServerWindowMs) {
      this.handleSuppressionWindow(options, now, playStateChanged, speedChanged);
      return;
    }

    // Do not overwrite user position if scrubbing
    if (this.isScrubbing) {
      if (playStateChanged) {
        this.isPlaying = options.isPlaying;
        this.syncTicker();
      }
      return;
    }

    this.trackId = options.trackId;
    this.isPlaying = options.isPlaying;

    const currentPos = this.getInterpolatedPosition(now);
    const drift = Math.abs(options.serverPositionMs - currentPos);

    // D-01: Drift threshold resync
    if (playStateChanged || drift > this.driftThresholdMs) {
      this.basePosition = Math.max(0, options.serverPositionMs);
      this.syncTime = now;
      this.lastSampleTime = now;
      this.notify();
    } else if (speedChanged) {
      this.notify();
    }

    this.syncTicker();
  }

  public scrubTo(targetMs: number): void {
    const clamped = this.durationMs > 0
      ? Math.min(this.durationMs, Math.max(0, targetMs))
      : Math.max(0, targetMs);

    this.isScrubbing = true;
    this.scrubPosition = clamped;
    this.lastSeekTime = nowMs();
    this.notify();

    if (this.seekTimer) {
      clearTimeout(this.seekTimer);
    }

    // D-04: Debounce RPC commit by 220ms
    this.seekTimer = setTimeout(() => {
      this.commitSeek(this.scrubPosition);
    }, this.debounceSeekMs);
  }

  public scrubDelta(deltaMs: number): void {
    const current = this.isScrubbing ? this.scrubPosition : this.getInterpolatedPosition();
    this.scrubTo(current + deltaMs);
  }

  public seekImmediate(targetMs: number): void {
    if (this.seekTimer) {
      clearTimeout(this.seekTimer);
      this.seekTimer = null;
    }
    const clamped = this.durationMs > 0
      ? Math.min(this.durationMs, Math.max(0, targetMs))
      : Math.max(0, targetMs);

    this.commitSeek(clamped);
  }

  private commitSeek(targetMs: number): void {
    const now = nowMs();
    this.isScrubbing = false;
    this.basePosition = targetMs;
    this.syncTime = now;
    this.lastSeekTime = now;
    this.notify();

    if (this.onSeekCommit) {
      try {
        const result = this.onSeekCommit(targetMs);
        if (result && typeof (result as Promise<void>).then === "function") {
          void (result as Promise<void>).then(
            () => {
              this.lastSeekTime = nowMs();
            },
            () => {
              console.debug("[Deckify PlaybackClock] seek commit rejected");
            },
          );
        }
      } catch (err) {
        console.debug("[Deckify PlaybackClock] seek commit threw:", err);
      }
    }
  }

  private syncTicker(): void {
    if (!this.isPlaying) {
      if (this.tickTimer) {
        clearInterval(this.tickTimer);
        this.tickTimer = null;
        this.activeTickIntervalMs = null;
      }
      return;
    }
    if (this.tickTimer !== null && this.activeTickIntervalMs === this.tickIntervalMs) {
      return;
    }
    this.startTicker();
  }

  private startTicker(): void {
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
      this.activeTickIntervalMs = null;
    }
    if (this.isPlaying) {
      this.activeTickIntervalMs = this.tickIntervalMs;
      this.tickTimer = setInterval(() => {
        if (!this.isScrubbing) {
          this.notify();
        }
      }, this.tickIntervalMs);
    }
  }

  public destroy(): void {
    if (this.seekTimer) {
      clearTimeout(this.seekTimer);
      this.seekTimer = null;
    }
    if (this.tickTimer) {
      clearInterval(this.tickTimer);
      this.tickTimer = null;
      this.activeTickIntervalMs = null;
    }
    this.listeners.clear();
  }
}

/**
 * Creates a persistent PlaybackClockController without subscribing the caller
 * component to 250ms/1Hz position ticks (D-20). Leaf components subscribe via
 * useClockPosition(clock).
 */
export function usePlaybackClockController(
  options: PlaybackClockOptions,
): PlaybackClockController {
  const {
    serverPositionMs,
    isPlaying,
    durationMs,
    trackId,
    playbackSpeed,
    driftThresholdMs,
    suppressServerWindowMs,
    debounceSeekMs,
    tickIntervalMs,
    onSeekCommit,
  } = options;
  const controllerRef = useRef<PlaybackClockController | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = new PlaybackClockController(options);
  }

  useEffect(() => {
    /* v8 ignore start -- controllerRef is already initialized synchronously above */
    if (!controllerRef.current) {
    /* v8 ignore stop -- end controllerRef is already initialized synchronously above */
      controllerRef.current = new PlaybackClockController({
        serverPositionMs,
        isPlaying,
        durationMs,
        trackId,
        playbackSpeed,
        driftThresholdMs,
        suppressServerWindowMs,
        debounceSeekMs,
        tickIntervalMs,
        onSeekCommit,
      });
    } else {
      controllerRef.current.updateOptions({
        serverPositionMs,
        isPlaying,
        durationMs,
        trackId,
        playbackSpeed,
        driftThresholdMs,
        suppressServerWindowMs,
        debounceSeekMs,
        tickIntervalMs,
        onSeekCommit,
      });
    }
  }, [
    serverPositionMs,
    isPlaying,
    durationMs,
    trackId,
    playbackSpeed,
    driftThresholdMs,
    suppressServerWindowMs,
    debounceSeekMs,
    tickIntervalMs,
    onSeekCommit,
  ]);

  useEffect(() => {
    // Keep the controller instance stable across React 19 Strict Mode double-effect remounts
    // so children never stay subscribed to a destroyed/orphaned instance.
    controllerRef.current?.updateOptions({
      serverPositionMs,
      isPlaying,
      durationMs,
      trackId,
      playbackSpeed,
      driftThresholdMs,
      suppressServerWindowMs,
      debounceSeekMs,
      tickIntervalMs,
      onSeekCommit,
    });
    return () => {
      controllerRef.current?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return controllerRef.current;
}

/**
 * Leaf hook that subscribes to a PlaybackClockController and only re-renders
 * the leaf component on clock ticks (D-20). Falls back to fallbackMs when
 * no controller is provided.
 */
export function useClockPosition(
  clock: Pick<PlaybackClockController, "positionMs" | "subscribe"> | null | undefined,
  fallbackMs = 0,
): number {
  const [pos, setPos] = useState<number>(() =>
    clock && typeof clock.positionMs === "number" ? clock.positionMs : fallbackMs,
  );

  useEffect(() => {
    if (!clock || typeof clock.subscribe !== "function") {
      setPos(fallbackMs);
      return;
    }
    setPos(clock.positionMs);
    return clock.subscribe(() => {
      setPos(clock.positionMs);
    });
  }, [clock, fallbackMs]);

  return clock && typeof clock.subscribe === "function" ? pos : fallbackMs;
}

function clampPosition(targetMs: number, durationMs: number): number {
  return durationMs > 0
    ? Math.min(durationMs, Math.max(0, targetMs))
    : Math.max(0, targetMs);
}

interface ClockScrubParams {
  durationMs: number;
  debounceSeekMs: number;
  isScrubbing: boolean;
  scrubPositionMs: number;
  getInterpolatedPosition: () => number;
  basePositionRef: MutableRefObject<number>;
  syncTimeRef: MutableRefObject<number>;
  lastSeekTimeRef: MutableRefObject<number | null>;
  seekTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  onSeekCommitRef: MutableRefObject<((targetMs: number) => Promise<void> | void) | undefined>;
  setIsScrubbing: (v: boolean) => void;
  setScrubPositionMs: (v: number) => void;
  setDisplayPositionMs: (v: number) => void;
}

function useClockScrubActions(params: ClockScrubParams) {
  const {
    durationMs,
    debounceSeekMs,
    isScrubbing,
    scrubPositionMs,
    getInterpolatedPosition,
    basePositionRef,
    syncTimeRef,
    lastSeekTimeRef,
    seekTimerRef,
    onSeekCommitRef,
    setIsScrubbing,
    setScrubPositionMs,
    setDisplayPositionMs,
  } = params;

  const commitSeek = useCallback(
    (targetMs: number) => {
      const now = nowMs();
      const clamped = clampPosition(targetMs, durationMs);

      setIsScrubbing(false);
      basePositionRef.current = clamped;
      syncTimeRef.current = now;
      lastSeekTimeRef.current = now;
      setDisplayPositionMs(clamped);

      /* v8 ignore start -- no-op when onSeekCommit callback is not provided */
      if (onSeekCommitRef.current) {
      /* v8 ignore stop -- end no-op when onSeekCommit callback is not provided */
        try {
          const result = onSeekCommitRef.current(clamped);
          if (result && typeof (result as Promise<void>).then === "function") {
            void (result as Promise<void>).then(
              () => {
                lastSeekTimeRef.current = nowMs();
              },
              () => {
                console.debug("[Deckify PlaybackClock] scrub seek commit rejected");
              },
            );
          }
        } catch (err) {
          console.debug("[Deckify PlaybackClock] scrub seek commit threw:", err);
        }
      }
    },
    [durationMs, basePositionRef, syncTimeRef, lastSeekTimeRef, onSeekCommitRef, setIsScrubbing, setDisplayPositionMs]
  );

  const scrubTo = useCallback(
    (targetMs: number) => {
      const clamped = clampPosition(targetMs, durationMs);
      lastSeekTimeRef.current = nowMs();
      setIsScrubbing(true);
      setScrubPositionMs(clamped);
      if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
      seekTimerRef.current = setTimeout(() => commitSeek(clamped), debounceSeekMs);
    },
    [durationMs, debounceSeekMs, commitSeek, lastSeekTimeRef, seekTimerRef, setIsScrubbing, setScrubPositionMs]
  );

  const scrubDelta = useCallback(
    (deltaMs: number) => {
      const current = isScrubbing ? scrubPositionMs : getInterpolatedPosition();
      scrubTo(current + deltaMs);
    },
    [isScrubbing, scrubPositionMs, getInterpolatedPosition, scrubTo]
  );

  const seekImmediate = useCallback(
    (targetMs: number) => {
      if (seekTimerRef.current) {
        clearTimeout(seekTimerRef.current);
        seekTimerRef.current = null;
      }
      commitSeek(targetMs);
    },
    [commitSeek, seekTimerRef]
  );

  useEffect(() => {
    return () => {
      if (seekTimerRef.current) clearTimeout(seekTimerRef.current);
    };
  }, [seekTimerRef]);

  return { scrubTo, scrubDelta, seekImmediate };
}

interface ClockSyncParams {
  serverPositionMs: number;
  isPlaying: boolean;
  trackId?: string | null;
  durationMs: number;
  driftThresholdMs: number;
  suppressServerWindowMs: number;
  isScrubbing: boolean;
  safeSpeed: number;
  getInterpolatedPosition: () => number;
  basePositionRef: MutableRefObject<number>;
  syncTimeRef: MutableRefObject<number>;
  lastSampleTimeRef: MutableRefObject<number>;
  speedRef: MutableRefObject<number>;
  prevTrackIdRef: MutableRefObject<string | null | undefined>;
  prevIsPlayingRef: MutableRefObject<boolean>;
  lastSeekTimeRef: MutableRefObject<number | null>;
  seekTimerRef: MutableRefObject<ReturnType<typeof setTimeout> | null>;
  setIsScrubbing: (v: boolean) => void;
  setScrubPositionMs: (v: number) => void;
  setDisplayPositionMs: (v: number) => void;
}

function applyClockServerSync(params: ClockSyncParams): void {
  const {
    serverPositionMs, isPlaying, trackId, durationMs, driftThresholdMs,
    suppressServerWindowMs, isScrubbing, safeSpeed, getInterpolatedPosition,
    basePositionRef, syncTimeRef, lastSampleTimeRef, speedRef, prevTrackIdRef,
    prevIsPlayingRef, lastSeekTimeRef, seekTimerRef, setIsScrubbing,
    setScrubPositionMs, setDisplayPositionMs,
  } = params;
  const now = nowMs();
  const speedChanged = Math.abs(safeSpeed - speedRef.current) > 0.001;
  if (speedChanged && !isScrubbing) {
    const anchoredPos = getInterpolatedPosition();
    basePositionRef.current = anchoredPos;
    syncTimeRef.current = now;
    speedRef.current = safeSpeed;
    setDisplayPositionMs(anchoredPos);
  } else if (speedChanged) {
    speedRef.current = safeSpeed;
  }

  const trackChanged = trackId !== prevTrackIdRef.current;
  const suspendJump = now - lastSampleTimeRef.current > MAX_CLOCK_DELTA_MS;
  if (trackChanged || suspendJump) {
    prevTrackIdRef.current = trackId;
    prevIsPlayingRef.current = isPlaying;
    if (seekTimerRef.current) {
      clearTimeout(seekTimerRef.current);
      seekTimerRef.current = null;
    }
    lastSeekTimeRef.current = null;
    setIsScrubbing(false);
    setScrubPositionMs(0);
    const clamped = clampPosition(serverPositionMs, durationMs);
    basePositionRef.current = clamped;
    syncTimeRef.current = now;
    lastSampleTimeRef.current = now;
    setDisplayPositionMs(clamped);
    return;
  }

  if (
    (lastSeekTimeRef.current !== null && now - lastSeekTimeRef.current < suppressServerWindowMs) ||
    isScrubbing
  ) {
    return;
  }

  const playStateChanged = isPlaying !== prevIsPlayingRef.current;
  prevTrackIdRef.current = trackId;
  prevIsPlayingRef.current = isPlaying;
  const drift = Math.abs(serverPositionMs - getInterpolatedPosition());
  if (playStateChanged || drift > driftThresholdMs) {
    const clamped = clampPosition(serverPositionMs, durationMs);
    basePositionRef.current = clamped;
    syncTimeRef.current = now;
    lastSampleTimeRef.current = now;
    setDisplayPositionMs(clamped);
  }
}

function useClockServerSync(params: ClockSyncParams) {
  useEffect(() => {
    applyClockServerSync(params);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    params.serverPositionMs, params.isPlaying, params.trackId, params.durationMs,
    params.driftThresholdMs, params.suppressServerWindowMs, params.isScrubbing,
    params.safeSpeed, params.getInterpolatedPosition, params.basePositionRef,
    params.syncTimeRef, params.lastSampleTimeRef, params.speedRef,
    params.prevTrackIdRef, params.prevIsPlayingRef, params.lastSeekTimeRef,
    params.seekTimerRef, params.setIsScrubbing, params.setScrubPositionMs,
    params.setDisplayPositionMs,
  ]);
}

function useClockRefsAndState(options: PlaybackClockOptions) {
  const safeSpeed = normalizePlaybackSpeed(options.playbackSpeed ?? 1.0);
  const basePositionRef = useRef<number>(options.serverPositionMs);
  const syncTimeRef = useRef<number>(nowMs());
  const lastSampleTimeRef = useRef<number>(syncTimeRef.current);
  const speedRef = useRef<number>(safeSpeed);
  const prevTrackIdRef = useRef<string | null | undefined>(options.trackId);
  const prevIsPlayingRef = useRef<boolean>(options.isPlaying);
  const lastSeekTimeRef = useRef<number | null>(null);
  const seekTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onSeekCommitRef = useRef(options.onSeekCommit);
  onSeekCommitRef.current = options.onSeekCommit;
  const [isScrubbing, setIsScrubbing] = useState<boolean>(false);
  const [scrubPositionMs, setScrubPositionMs] = useState<number>(options.serverPositionMs);
  const [displayPositionMs, setDisplayPositionMs] = useState<number>(options.serverPositionMs);
  return {
    safeSpeed, basePositionRef, syncTimeRef, lastSampleTimeRef, speedRef,
    prevTrackIdRef, prevIsPlayingRef, lastSeekTimeRef, seekTimerRef, onSeekCommitRef,
    isScrubbing, setIsScrubbing, scrubPositionMs, setScrubPositionMs,
    displayPositionMs, setDisplayPositionMs,
  };
}

/**
 * React hook providing live interpolated playback clock and debounced seeking.
 */
export function usePlaybackClock(options: PlaybackClockOptions): UsePlaybackClockResult {
  const {
    serverPositionMs, isPlaying, durationMs, trackId,
    driftThresholdMs = 1200,
    suppressServerWindowMs = DEFAULT_INTENT_PROTECTION_MS,
    debounceSeekMs = 220,
    tickIntervalMs = 250,
  } = options;
  const state = useClockRefsAndState(options);
  const {
    basePositionRef, syncTimeRef, lastSampleTimeRef, speedRef,
    isScrubbing, scrubPositionMs, displayPositionMs, setDisplayPositionMs,
  } = state;

  const getInterpolatedPosition = useCallback(() => {
    const now = nowMs();
    if (now - lastSampleTimeRef.current > MAX_CLOCK_DELTA_MS) {
      lastSampleTimeRef.current = now;
      syncTimeRef.current = now;
      return clampPosition(basePositionRef.current, durationMs);
    }
    lastSampleTimeRef.current = now;
    const elapsed = isPlaying ? Math.max(0, now - syncTimeRef.current) * speedRef.current : 0;
    return clampPosition(basePositionRef.current + elapsed, durationMs);
  }, [isPlaying, durationMs, basePositionRef, lastSampleTimeRef, speedRef, syncTimeRef]);

  useEffect(() => {
    if (!isPlaying || isScrubbing) return;
    const id = setInterval(() => setDisplayPositionMs(getInterpolatedPosition()), tickIntervalMs);
    return () => clearInterval(id);
  }, [isPlaying, isScrubbing, tickIntervalMs, getInterpolatedPosition, setDisplayPositionMs]);

  useClockServerSync({
    serverPositionMs, isPlaying, trackId, durationMs, driftThresholdMs,
    suppressServerWindowMs, getInterpolatedPosition, ...state,
  });

  const { scrubTo, scrubDelta, seekImmediate } = useClockScrubActions({
    durationMs, debounceSeekMs, getInterpolatedPosition, ...state,
  });

  return {
    positionMs: isScrubbing ? scrubPositionMs : displayPositionMs,
    isScrubbing,
    scrubTo,
    scrubDelta,
    seekImmediate,
  };
}
