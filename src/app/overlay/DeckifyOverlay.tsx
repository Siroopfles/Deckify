import { FC, useState, useEffect, useMemo, useRef } from "react";
import { FaMusic, FaPlay, FaPause } from "react-icons/fa";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import {
  isValidCanvasUrl,
  resolveSafeArtworkUrl,
} from "../../shared/components/imagePipeline";

/**
 * APP-25: cover URLs reaching the overlay must be CSP-safe direct URLs or
 * allowlisted remote/local-cover URLs for the DeckifyImage Base64 proxy.
 * Prefix-bypass loopback and SVG/HTML data URIs are dropped.
 */
export function resolveSafeCoverUrl(raw?: string | null): string | null {
  return resolveSafeArtworkUrl(raw);
}
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { FeatureStatus, SyncedLine, isFeatureActive } from "../../contracts/types";
import { getThemeCssVars, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { nowMs } from "../../core/time";

export interface OverlayTrack {
  name?: string;
  artist?: string;
  album?: string;
  artwork_url?: string | null;
  image_url?: string | null;
  duration_ms?: number;
  media_type?: string;
  track_id?: string;
  id?: string;
}

export interface DeckifyOverlayProps {
  track?: OverlayTrack | null;
  isPlaying?: boolean;
  position?: "top-left" | "top-right" | "bottom-left" | "bottom-right" | string;
  visible?: boolean;
  autoHide?: boolean;
  autoHideDurationMs?: number;
  showProgress?: boolean;
  positionMs?: number;
  durationMs?: number;
  lyricsEnabled?: boolean;
  lyricsOffsetMs?: number;
  trackLyricsOffsetMs?: number;
  sinkLatencyOffsetMs?: number;
  romanizeOverlayEnabled?: boolean;
  romanizeDisplayStyle?: "dual" | "romanized_only";
  syncedLyrics?: SyncedLine[];
  lyricsLoaded?: boolean;
  onVisibilityChange?: (visible: boolean) => void;
  featureStatuses?: FeatureStatus[];
  displayMode?: "compact" | "tv-corner";
  alwaysVisible?: boolean;
  canvasUrl?: string | null;
  ecoActive?: boolean;
}

function useOverlayVisibility(params: {
  track: OverlayTrack | null | undefined;
  isPlaying: boolean;
  visible: boolean;
  autoHide: boolean;
  autoHideDurationMs: number;
  alwaysVisible: boolean;
  onVisibilityChange?: (visible: boolean) => void;
}): boolean {
  const { track, isPlaying, visible, autoHide, autoHideDurationMs, alwaysVisible, onVisibilityChange } = params;
  const effectiveAutoHide = autoHide && !alwaysVisible;
  const [isVisible, setIsVisible] = useState<boolean>(
    Boolean(visible && track && track.name && (isPlaying || alwaysVisible))
  );
  const isVisibleRef = useRef<boolean>(isVisible);
  isVisibleRef.current = isVisible;
  const hideTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const onVisibilityChangeRef = useRef(onVisibilityChange);
  onVisibilityChangeRef.current = onVisibilityChange;

  const hasTrack = Boolean(track && track.name);
  const effectiveVisible = Boolean(isVisible && visible && hasTrack);

  useEffect(() => {
    onVisibilityChangeRef.current?.(effectiveVisible);
  }, [effectiveVisible]);

  useEffect(() => {
    return () => {
      onVisibilityChangeRef.current?.(false);
    };
  }, []);

  const clampedAutoHideMs = Math.min(15000, Math.max(3000, autoHideDurationMs ?? 6000));

  useEffect(() => {
    if (hideTimerRef.current) {
      clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    if (pauseTimerRef.current) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }

    if (!visible || !hasTrack) {
      setIsVisible(false);
      return;
    }

    if (alwaysVisible) {
      setIsVisible(true);
      return;
    }

    if (isPlaying) {
      setIsVisible(true);
      if (effectiveAutoHide) {
        hideTimerRef.current = setTimeout(() => setIsVisible(false), clampedAutoHideMs);
      }
    } else if (effectiveAutoHide && isVisibleRef.current) {
      // Music is paused: grace period (D-04: 3-4s with pause icon before fading)
      pauseTimerRef.current = setTimeout(() => setIsVisible(false), 3500);
    }

    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    };
  }, [isPlaying, hasTrack, track?.track_id, track?.id, track?.name, visible, effectiveAutoHide, alwaysVisible, clampedAutoHideMs]);

  return isVisible;
}

function findActiveLyricIndex(syncedLyrics: SyncedLine[], effectivePosMs: number): number {
  let idx = -1;
  for (let i = 0; i < syncedLyrics.length; i++) {
    if (syncedLyrics[i].time_ms <= effectivePosMs) idx = i;
    else break;
  }
  return idx;
}

export function computeEffectiveLyricPosMs(
  anchor: { posMs: number; atMs: number },
  lyricsOffsetMs: number,
  trackLyricsOffsetMs: number,
  sinkLatencyOffsetMs = 0,
): number {
  const rawGlobal = Number.isFinite(lyricsOffsetMs) ? lyricsOffsetMs : 0;
  const clampedGlobal = Math.min(2000, Math.max(-2000, rawGlobal));
  const rawTrack = Number.isFinite(trackLyricsOffsetMs) ? trackLyricsOffsetMs : 0;
  const clampedTrack = Math.min(10000, Math.max(-10000, rawTrack));
  const rawSink = Number.isFinite(sinkLatencyOffsetMs) ? sinkLatencyOffsetMs : 0;
  const clampedSinkLatency = Math.min(500, Math.max(-500, rawSink));
  return anchor.posMs + Math.max(0, nowMs() - anchor.atMs) + clampedGlobal - clampedTrack - clampedSinkLatency;
}

function useOverlayActiveLyric(params: {
  track: OverlayTrack | null | undefined;
  isPlaying: boolean;
  positionMs: number;
  lyricsEnabled: boolean;
  lyricsOffsetMs: number;
  trackLyricsOffsetMs: number;
  sinkLatencyOffsetMs: number;
  syncedLyrics: SyncedLine[];
}): number {
  const {
    track,
    isPlaying,
    positionMs,
    lyricsEnabled,
    lyricsOffsetMs,
    trackLyricsOffsetMs,
    sinkLatencyOffsetMs,
    syncedLyrics,
  } = params;
  const [activeLineIndex, setActiveLineIndex] = useState<number>(-1);
  const lyricTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevLyricTrackRef = useRef<string | undefined>(track?.track_id || track?.id || track?.name);
  const posAnchorRef = useRef<{ posMs: number; atMs: number }>({ posMs: positionMs, atMs: nowMs() });

  useEffect(() => {
    posAnchorRef.current = { posMs: positionMs, atMs: nowMs() };
  }, [positionMs, isPlaying, track?.track_id, track?.id, track?.name]);

  useEffect(() => {
    const currentTrackId = track?.track_id || track?.id || track?.name;
    if (lyricTimerRef.current) {
      clearTimeout(lyricTimerRef.current);
      lyricTimerRef.current = null;
    }
    if (!lyricsEnabled || prevLyricTrackRef.current !== currentTrackId) {
      prevLyricTrackRef.current = currentTrackId;
      setActiveLineIndex(-1);
      if (!lyricsEnabled) return;
    }
    if (!isPlaying) {
      if (syncedLyrics.length > 0) {
        const effectivePosMs = computeEffectiveLyricPosMs(
          posAnchorRef.current,
          lyricsOffsetMs,
          trackLyricsOffsetMs,
          sinkLatencyOffsetMs,
        );
        setActiveLineIndex(findActiveLyricIndex(syncedLyrics, effectivePosMs));
      }
      return;
    }
    if (syncedLyrics.length === 0) {
      setActiveLineIndex(-1);
      return;
    }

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
      const effectivePosMs = computeEffectiveLyricPosMs(
        posAnchorRef.current,
        lyricsOffsetMs,
        trackLyricsOffsetMs,
        sinkLatencyOffsetMs,
      );
      const idx = findActiveLyricIndex(syncedLyrics, effectivePosMs);
      const nextIdx = idx + 1;
      if (nextIdx < syncedLyrics.length) {
        lyricTimerRef.current = setTimeout(scheduleNext, Math.max(16, syncedLyrics[nextIdx].time_ms - effectivePosMs));
      }
      setActiveLineIndex(idx);
    };

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.hidden) {
        clearPending();
      } else {
        scheduleNext();
      }
    };

    scheduleNext();
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    return () => {
      cancelled = true;
      clearPending();
      if (typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [
    lyricsEnabled, syncedLyrics, isPlaying, positionMs, lyricsOffsetMs,
    trackLyricsOffsetMs, sinkLatencyOffsetMs, track?.track_id, track?.id, track?.name,
  ]);

  return activeLineIndex;
}

function computeLyricDisplay(params: {
  syncedLyrics: SyncedLine[];
  lyricsLoaded: boolean;
  activeLineIndex: number;
  effectiveRomanizeOverlayEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
}) {
  const {
    syncedLyrics,
    lyricsLoaded,
    activeLineIndex,
    effectiveRomanizeOverlayEnabled,
    romanizeDisplayStyle,
  } = params;
  if (syncedLyrics.length === 0 && lyricsLoaded) {
    return {
      displayLyricText: "No synced lyrics",
      lyricDisplayKey: "no-synced-lyrics",
      hasActiveLine: false,
      activeRomanized: undefined as string | undefined,
      showDualRomanized: false,
      showSingleRomanized: false,
    };
  }
  const activeLine =
    lyricsLoaded && activeLineIndex >= 0 && activeLineIndex < syncedLyrics.length
      ? syncedLyrics[activeLineIndex]
      : undefined;
  if (!activeLine) {
    return {
      displayLyricText: "♪ •••",
      lyricDisplayKey: "placeholder",
      hasActiveLine: false,
      activeRomanized: undefined as string | undefined,
      showDualRomanized: false,
      showSingleRomanized: false,
    };
  }
  const activeRomanized =
    effectiveRomanizeOverlayEnabled && activeLine.romanized ? activeLine.romanized : undefined;
  const isRomanizedOnly = romanizeDisplayStyle === "romanized_only";
  return {
    displayLyricText: activeRomanized && isRomanizedOnly ? activeRomanized : activeLine.text,
    lyricDisplayKey: `line-${activeLineIndex}-${activeLine.time_ms}`,
    hasActiveLine: true,
    activeRomanized,
    showDualRomanized: Boolean(activeRomanized && !isRomanizedOnly),
    showSingleRomanized: Boolean(activeRomanized && isRomanizedOnly),
  };
}

const OverlayCanvasVideo: FC<{
  src: string;
  size: number;
  shouldPlay: boolean;
  onError: () => void;
}> = ({ src, size, shouldPlay, onError }) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (shouldPlay) {
      void el.play?.()?.catch?.(() => {});
    } else {
      el.pause?.();
    }
  }, [shouldPlay, src]);
  useEffect(() => {
    const el = videoRef.current;
    return () => { el?.pause?.(); };
  }, []);
  return (
    <video
      ref={videoRef}
      data-testid="overlay-canvas-video"
      src={src}
      width={size}
      height={size}
      muted
      loop
      autoPlay={shouldPlay}
      playsInline
      onError={onError}
      style={{
        width: size,
        height: size,
        borderRadius: 6,
        objectFit: "cover",
        flexShrink: 0,
      }}
    />
  );
};

function renderOverlayArtwork(params: {
  art: string | null | undefined;
  artSize: number;
  musicIconSize: number;
  shouldShowCanvas: boolean;
  shouldPlayCanvas: boolean;
  canvasUrl?: string | null;
  onCanvasError: () => void;
}) {
  const { art, artSize, musicIconSize, shouldShowCanvas, shouldPlayCanvas, canvasUrl, onCanvasError } = params;
  if (shouldShowCanvas && canvasUrl) {
    return (
      <OverlayCanvasVideo
        src={canvasUrl}
        size={artSize}
        shouldPlay={shouldPlayCanvas}
        onError={onCanvasError}
      />
    );
  }
  if (art) {
    return (
      <DeckifyImage
        src={art}
        width={artSize}
        height={artSize}
        style={{ borderRadius: 6, objectFit: "cover", flexShrink: 0 }}
      />
    );
  }
  return (
    <div
      style={{
        width: artSize,
        height: artSize,
        borderRadius: 6,
        background: "#282828",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <FaMusic size={musicIconSize} color="var(--deckify-accent, #1DB954)" />
    </div>
  );
}

function renderOverlayTrackRow(params: {
  art: string | null | undefined;
  displayTitle: string;
  artist?: string;
  isPlaying: boolean;
  isTvCorner: boolean;
  shouldShowCanvas: boolean;
  shouldPlayCanvas: boolean;
  canvasUrl?: string | null;
  onCanvasError: () => void;
}) {
  const { art, displayTitle, artist, isPlaying, isTvCorner, shouldShowCanvas, shouldPlayCanvas, canvasUrl, onCanvasError } = params;
  const artSize = isTvCorner ? 56 : 36;
  const titleFontSize = isTvCorner ? 16 : 12;
  const artistFontSize = isTvCorner ? 13 : 10;
  const iconSize = isTvCorner ? 12 : 9;
  const musicIconSize = isTvCorner ? 22 : 16;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: isTvCorner ? 12 : 10 }}>
      {renderOverlayArtwork({
        art,
        artSize,
        musicIconSize,
        shouldShowCanvas,
        shouldPlayCanvas,
        canvasUrl,
        onCanvasError,
      })}
      <div style={{ overflow: "hidden", display: "flex", flexDirection: "column", gap: isTvCorner ? 4 : 2 }}>
        <div
          style={{
            fontSize: titleFontSize,
            fontWeight: 700,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
            display: "flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          {isPlaying ? (
            <FaPlay size={iconSize} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
          ) : (
            <FaPause size={iconSize} color="#888" style={{ flexShrink: 0 }} />
          )}
          <span>{displayTitle}</span>
        </div>
        {artist && (
          <div
            style={{
              fontSize: artistFontSize,
              opacity: 0.7,
              whiteSpace: "nowrap",
              overflow: "hidden",
              textOverflow: "ellipsis",
            }}
          >
            {artist}
          </div>
        )}
      </div>
    </div>
  );
}

function getLyricRowMetrics(showDual: boolean, showSingle: boolean, isTvCorner: boolean): React.CSSProperties {
  if (showDual) {
    return { minHeight: isTvCorner ? 40 : 32, lineHeight: isTvCorner ? "20px" : "16px", fontSize: isTvCorner ? 14 : 12 };
  }
  if (showSingle) {
    return { height: isTvCorner ? 24 : 20, lineHeight: isTvCorner ? "24px" : "20px", fontSize: isTvCorner ? 14 : 12 };
  }
  return { height: isTvCorner ? 22 : 18, lineHeight: isTvCorner ? "22px" : "18px", fontSize: isTvCorner ? 14 : 11 };
}

function renderOverlayLyricRow(params: {
  display: ReturnType<typeof computeLyricDisplay>;
  isPlaying: boolean;
  animationsSuspended: boolean;
  isTvCorner: boolean;
}) {
  const { display, isPlaying, animationsSuspended, isTvCorner } = params;
  const {
    displayLyricText,
    lyricDisplayKey,
    hasActiveLine,
    activeRomanized,
    showDualRomanized,
    showSingleRomanized,
  } = display;
  const rowMetrics = getLyricRowMetrics(showDualRomanized, showSingleRomanized, isTvCorner);

  const lineStyle: React.CSSProperties = {
    display: "block",
    whiteSpace: "nowrap",
    overflow: "hidden",
    textOverflow: "ellipsis",
    animation: animationsSuspended ? "none" : "deckifyLyricFadeIn 200ms ease",
  };

  return (
    <div
      data-testid="overlay-lyric-row"
      style={{
        ...rowMetrics,
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        borderTop: "1px solid rgba(255, 255, 255, 0.08)",
        paddingTop: 4,
        marginTop: 4,
        opacity: isPlaying ? 1 : 0.5,
        transition: animationsSuspended ? "none" : "opacity 200ms ease",
        color: hasActiveLine ? "rgba(255, 255, 255, 0.90)" : "rgba(255, 255, 255, 0.55)",
      }}
    >
      {showDualRomanized && activeRomanized
        ? [
            <span key={lyricDisplayKey} style={lineStyle}>
              {displayLyricText}
            </span>,
            <span
              key={`${lyricDisplayKey}-roma`}
              data-testid="overlay-lyric-romanized"
              style={{
                display: "block",
                fontSize: isTvCorner ? 13 : 12,
                opacity: 0.72,
                whiteSpace: "nowrap",
                overflow: "hidden",
                textOverflow: "ellipsis",
              }}
            >
              {activeRomanized}
            </span>,
          ]
        : (
            <span key={lyricDisplayKey} style={lineStyle}>
              {displayLyricText}
            </span>
          )}
    </div>
  );
}

function renderOverlayProgressBar(params: {
  positionMs: number;
  durationMs: number;
  animationsSuspended: boolean;
}) {
  const { positionMs, durationMs, animationsSuspended } = params;
  const widthPct =
    durationMs > 0
      ? Math.min(100, Math.max(0, (positionMs / durationMs) * 100))
      : Math.min(100, Math.max(8, (positionMs / 25000) * 100));
  return (
    <div
      data-testid="overlay-progress-bar"
      style={{
        width: "100%",
        height: 2,
        background: "rgba(255, 255, 255, 0.15)",
        borderRadius: 1,
        overflow: "hidden",
        marginTop: 2,
      }}
    >
      <div
        style={{
          height: "100%",
          width: `${widthPct}%`,
          background: "var(--deckify-accent, #1DB954)",
          transition: animationsSuspended ? "none" : "width 0.25s linear",
        }}
      />
    </div>
  );
}

export function normalizeOverlayCorner(position: string): "top-left" | "top-right" | "bottom-left" | "bottom-right" {
  const normalized = position.trim().toLowerCase().replace(/_/g, "-");
  if (normalized === "top-left" || normalized === "top-right" || normalized === "bottom-left" || normalized === "bottom-right") {
    return normalized;
  }
  return "top-right";
}

function getCornerOffsets(position: string, isTvCorner: boolean): React.CSSProperties {
  const corner = normalizeOverlayCorner(position);
  const edge = isTvCorner ? 24 : 16;
  const isTop = corner.startsWith("top");
  const isLeft = corner.endsWith("left");
  return {
    top: isTop ? edge : undefined,
    bottom: isTop ? undefined : edge,
    left: isLeft ? edge : undefined,
    right: isLeft ? undefined : edge,
  };
}

function isOverlayBlurActive(params: {
  isVisible: boolean;
  isPlaying: boolean;
  ecoActive: boolean;
  animationsSuspended: boolean;
}): boolean {
  const { isVisible, isPlaying, ecoActive, animationsSuspended } = params;
  const isDocHidden = typeof document !== "undefined" && Boolean(document.hidden);
  const blurEnabled = isVisible && isPlaying && !ecoActive && !animationsSuspended && !isDocHidden;
  return blurEnabled;
}

function buildOverlayPosStyle(params: {
  position: string;
  accent: ReturnType<typeof useAccentTheme>["accent"];
  animationsSuspended: boolean;
  isVisible: boolean;
  isPlaying: boolean;
  ecoActive: boolean;
  isTvCorner: boolean;
}): React.CSSProperties {
  const { position, accent, animationsSuspended, isVisible, isTvCorner } = params;
  const isTop = normalizeOverlayCorner(position).startsWith("top");
  const blurEnabled = isOverlayBlurActive(params);
  return {
    ...getSemanticThemeVars(),
    ...getThemeCssVars(accent, animationsSuspended),
    position: "fixed",
    zIndex: 9999,
    pointerEvents: "none",
    ...getCornerOffsets(position, isTvCorner),
    background: "var(--deckify-bg, rgba(18, 18, 18, 0.88))",
    ...(blurEnabled ? { backdropFilter: "blur(12px)" } : {}),
    border: "1px solid rgba(255, 255, 255, 0.12)",
    borderRadius: isTvCorner ? 12 : 10,
    padding: isTvCorner ? "12px 16px" : "8px 12px",
    display: "flex",
    flexDirection: "column",
    gap: isTvCorner ? 8 : 6,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.6)",
    color: "var(--deckify-text, #fff)",
    maxWidth: isTvCorner ? 420 : 320,
    opacity: isVisible ? 1 : 0,
    transform: isVisible ? "translateY(0)" : isTop ? "translateY(-10px)" : "translateY(10px)",
    transition: animationsSuspended
      ? "none"
      : "opacity 0.35s cubic-bezier(0.16, 1, 0.3, 1), transform 0.35s cubic-bezier(0.16, 1, 0.3, 1)",
    overflow: "hidden",
  };
}

function renderOverlayCardBody(params: {
  track: OverlayTrack;
  isPlaying: boolean;
  lyricsEnabled: boolean;
  animationsSuspended: boolean;
  lyricDisplay: ReturnType<typeof computeLyricDisplay>;
  showProgress: boolean;
  positionMs: number;
  durationMs: number;
  isTvCorner: boolean;
  shouldShowCanvas: boolean;
  shouldPlayCanvas: boolean;
  canvasUrl?: string | null;
  onCanvasError: () => void;
}) {
  const {
    track,
    isPlaying,
    lyricsEnabled,
    animationsSuspended,
    lyricDisplay,
    showProgress,
    positionMs,
    durationMs,
    isTvCorner,
    shouldShowCanvas,
    shouldPlayCanvas,
    canvasUrl,
    onCanvasError,
  } = params;
  const rawTitle = track.name || "";
  const displayTitle = rawTitle.length > 45 ? `${rawTitle.slice(0, 45)}...` : rawTitle;
  const shouldShowProgress = showProgress && (durationMs > 0 || track.media_type === "dj_interlude");
  return (
    <DeckifyErrorBoundary mode="silent" label="DeckifyOverlay">
      <div
        style={{
          position: "absolute",
          inset: 0,
          background:
            "radial-gradient(circle at top right, rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16), transparent 65%)",
          pointerEvents: "none",
        }}
      />
      {lyricsEnabled && !animationsSuspended && (
        <style>{`@keyframes deckifyLyricFadeIn { from { opacity: 0; } to { opacity: 1; } }`}</style>
      )}
      {renderOverlayTrackRow({
        art: resolveSafeCoverUrl(track.artwork_url || track.image_url),
        displayTitle,
        artist: track.artist,
        isPlaying,
        isTvCorner,
        shouldShowCanvas,
        shouldPlayCanvas,
        canvasUrl,
        onCanvasError,
      })}
      {lyricsEnabled &&
        renderOverlayLyricRow({ display: lyricDisplay, isPlaying, animationsSuspended, isTvCorner })}
      {shouldShowProgress &&
        renderOverlayProgressBar({ positionMs, durationMs, animationsSuspended })}
    </DeckifyErrorBoundary>
  );
}

const DEFAULT_OVERLAY_PROPS = {
  isPlaying: false,
  position: "top-right",
  visible: true,
  autoHide: false,
  autoHideDurationMs: 6000,
  showProgress: false,
  positionMs: 0,
  durationMs: 0,
  lyricsEnabled: false,
  lyricsOffsetMs: 0,
  trackLyricsOffsetMs: 0,
  sinkLatencyOffsetMs: 0,
  romanizeOverlayEnabled: false,
  romanizeDisplayStyle: "dual" as const,
  syncedLyrics: [] as SyncedLine[],
  lyricsLoaded: false,
  displayMode: "compact" as "compact" | "tv-corner",
  alwaysVisible: false,
  canvasUrl: null as string | null,
  ecoActive: false,
};

export const DeckifyOverlay: FC<DeckifyOverlayProps> = (rawProps) => {
  const props = { ...DEFAULT_OVERLAY_PROPS, ...rawProps };
  const {
    track, isPlaying, position, visible, autoHide, autoHideDurationMs,
    showProgress, positionMs, durationMs, lyricsEnabled, lyricsOffsetMs,
    trackLyricsOffsetMs, sinkLatencyOffsetMs, romanizeOverlayEnabled, romanizeDisplayStyle,
    syncedLyrics, lyricsLoaded, onVisibilityChange, featureStatuses,
    displayMode, alwaysVisible, canvasUrl, ecoActive,
  } = props;
  const isTvCorner = displayMode === "tv-corner";
  const [canvasFailed, setCanvasFailed] = useState<boolean>(false);
  useEffect(() => {
    setCanvasFailed(false);
  }, [canvasUrl]);
  const shouldShowCanvas = Boolean(
    canvasUrl && isValidCanvasUrl(canvasUrl) && !ecoActive && !canvasFailed
  );
  const effectiveRomanizeOverlayEnabled =
    romanizeOverlayEnabled && isFeatureActive(featureStatuses, "romanize");
  const { accent, animationsSuspended } = useAccentTheme();
  const isVisible = useOverlayVisibility({
    track, isPlaying, visible, autoHide, autoHideDurationMs, alwaysVisible, onVisibilityChange,
  });
  const sortedSyncedLyrics = useMemo(
    () =>
      syncedLyrics.length > 1
        ? [...syncedLyrics].sort((a, b) => a.time_ms - b.time_ms)
        : syncedLyrics,
    [syncedLyrics],
  );
  const activeLineIndex = useOverlayActiveLyric({
    track, isPlaying, positionMs, lyricsEnabled, lyricsOffsetMs, trackLyricsOffsetMs, sinkLatencyOffsetMs,
    syncedLyrics: sortedSyncedLyrics,
  });

  if (!track?.name) return null;

  const isDocHidden = typeof document !== "undefined" && Boolean(document.hidden);
  const shouldPlayCanvas = Boolean(shouldShowCanvas && isVisible && isPlaying && !ecoActive && !isDocHidden);

  const lyricDisplay = computeLyricDisplay({
    syncedLyrics: sortedSyncedLyrics,
    lyricsLoaded,
    activeLineIndex,
    effectiveRomanizeOverlayEnabled,
    romanizeDisplayStyle,
  });
  const posStyle = buildOverlayPosStyle({
    position,
    accent,
    animationsSuspended,
    isVisible,
    isPlaying,
    ecoActive: Boolean(ecoActive),
    isTvCorner,
  });

  return (
    <div style={posStyle} className="deckify-ingame-overlay" data-deckify-overlay="true" data-display-mode={displayMode}>
      {renderOverlayCardBody({
        track,
        isPlaying,
        lyricsEnabled,
        animationsSuspended,
        lyricDisplay,
        showProgress,
        positionMs,
        durationMs,
        isTvCorner,
        shouldShowCanvas,
        shouldPlayCanvas,
        canvasUrl,
        onCanvasError: () => setCanvasFailed(true),
      })}
    </div>
  );
};

export default DeckifyOverlay;
