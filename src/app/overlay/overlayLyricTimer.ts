import type { SyncedLine } from "../../contracts/types";

export interface PosAnchor {
  posMs: number;
  atMs: number;
}

export function scheduleOverlayLyricTicks(params: {
  lyricTimerRef: { current: ReturnType<typeof setTimeout> | null };
  posAnchorRef: { current: PosAnchor };
  syncedLyrics: SyncedLine[];
  lyricsOffsetMs: number;
  trackLyricsOffsetMs: number;
  sinkLatencyOffsetMs: number;
  computeEffectivePosMs: (
    anchor: PosAnchor,
    lyricsOffsetMs: number,
    trackLyricsOffsetMs: number,
    sinkLatencyOffsetMs: number,
  ) => number;
  findActiveIndex: (lines: SyncedLine[], posMs: number) => number;
  setActiveLineIndex: (idx: number) => void;
}): () => void {
  const {
    lyricTimerRef,
    posAnchorRef,
    syncedLyrics,
    lyricsOffsetMs,
    trackLyricsOffsetMs,
    sinkLatencyOffsetMs,
    computeEffectivePosMs,
    findActiveIndex,
    setActiveLineIndex,
  } = params;
  let cancelled = false;
  const clearPending = () => {
    if (lyricTimerRef.current) {
      clearTimeout(lyricTimerRef.current);
      lyricTimerRef.current = null;
    }
  };
  const scheduleNext = () => {
    clearPending();
    if (cancelled || (typeof document !== "undefined" && document.hidden)) return;
    const effectivePosMs = computeEffectivePosMs(
      posAnchorRef.current,
      lyricsOffsetMs,
      trackLyricsOffsetMs,
      sinkLatencyOffsetMs,
    );
    const idx = findActiveIndex(syncedLyrics, effectivePosMs);
    const nextIdx = idx + 1;
    if (nextIdx < syncedLyrics.length) {
      lyricTimerRef.current = setTimeout(
        scheduleNext,
        Math.max(16, syncedLyrics[nextIdx].time_ms - effectivePosMs),
      );
    }
    setActiveLineIndex(idx);
  };
  const handleVisibilityChange = () => {
    if (typeof document !== "undefined" && document.hidden) clearPending();
    else scheduleNext();
  };
  scheduleNext();
  /* v8 ignore start -- SSR/non-browser document guard */
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  /* v8 ignore stop -- end SSR/non-browser document guard */
  return () => {
    cancelled = true;
    clearPending();
    /* v8 ignore start -- SSR/non-browser document guard */
    if (typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    /* v8 ignore stop -- end SSR/non-browser document guard */
  };
}
