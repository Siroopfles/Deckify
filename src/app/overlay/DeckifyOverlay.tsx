import { FC, useState, useEffect, useRef } from "react";
import { FaMusic, FaPlay, FaPause } from "react-icons/fa";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { FeatureStatus, SyncedLine, isFeatureActive } from "../../contracts/types";
import { getThemeCssVars, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";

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
}

function useOverlayVisibility(params: {
  track: OverlayTrack | null | undefined;
  isPlaying: boolean;
  visible: boolean;
  autoHide: boolean;
  autoHideDurationMs: number;
  onVisibilityChange?: (visible: boolean) => void;
}): boolean {
  const { track, isPlaying, visible, autoHide, autoHideDurationMs, onVisibilityChange } = params;
  const [isVisible, setIsVisible] = useState<boolean>(
    Boolean(visible && track && track.name && isPlaying)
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

    if (isPlaying) {
      setIsVisible(true);
      if (autoHide) {
        hideTimerRef.current = setTimeout(() => setIsVisible(false), clampedAutoHideMs);
      }
    } else if (autoHide && isVisibleRef.current) {
      // Music is paused: grace period (D-04: 3-4s with pause icon before fading)
      pauseTimerRef.current = setTimeout(() => setIsVisible(false), 3500);
    }

    return () => {
      if (hideTimerRef.current) clearTimeout(hideTimerRef.current);
      if (pauseTimerRef.current) clearTimeout(pauseTimerRef.current);
    };
  }, [isPlaying, hasTrack, track?.track_id, track?.id, track?.name, visible, autoHide, clampedAutoHideMs]);

  return isVisible;
}

function findActiveLyricIndex(syncedLyrics: SyncedLine[], effectivePosMs: number): number {
  let idx = -1;
  for (let i = 0; i < syncedLyrics.length; i++) {
    if (syncedLyrics[i].timeMs <= effectivePosMs) idx = i;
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
  return anchor.posMs + Math.max(0, Date.now() - anchor.atMs) + clampedGlobal - clampedTrack - clampedSinkLatency;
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
  const posAnchorRef = useRef<{ posMs: number; atMs: number }>({ posMs: positionMs, atMs: Date.now() });

  useEffect(() => {
    posAnchorRef.current = { posMs: positionMs, atMs: Date.now() };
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
    if (!isPlaying) return;
    if (syncedLyrics.length === 0) {
      setActiveLineIndex(-1);
      return;
    }

    const scheduleNext = () => {
      const effectivePosMs = computeEffectiveLyricPosMs(
        posAnchorRef.current,
        lyricsOffsetMs,
        trackLyricsOffsetMs,
        sinkLatencyOffsetMs,
      );
      const idx = findActiveLyricIndex(syncedLyrics, effectivePosMs);
      setActiveLineIndex(idx);
      const nextIdx = idx + 1;
      if (nextIdx < syncedLyrics.length) {
        lyricTimerRef.current = setTimeout(scheduleNext, Math.max(16, syncedLyrics[nextIdx].timeMs - effectivePosMs));
      }
    };

    scheduleNext();
    return () => {
      if (lyricTimerRef.current) {
        clearTimeout(lyricTimerRef.current);
        lyricTimerRef.current = null;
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
    lyricDisplayKey: `line-${activeLineIndex}-${activeLine.timeMs}`,
    hasActiveLine: true,
    activeRomanized,
    showDualRomanized: Boolean(activeRomanized && !isRomanizedOnly),
    showSingleRomanized: Boolean(activeRomanized && isRomanizedOnly),
  };
}

function renderOverlayTrackRow(params: {
  art: string | null | undefined;
  displayTitle: string;
  artist?: string;
  isPlaying: boolean;
}) {
  const { art, displayTitle, artist, isPlaying } = params;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
      {art ? (
        <DeckifyImage
          src={art}
          width={36}
          height={36}
          style={{ borderRadius: 6, objectFit: "cover", flexShrink: 0 }}
        />
      ) : (
        <div
          style={{
            width: 36,
            height: 36,
            borderRadius: 6,
            background: "#282828",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            flexShrink: 0,
          }}
        >
          <FaMusic size={16} color="var(--deckify-accent, #1DB954)" />
        </div>
      )}
      <div style={{ overflow: "hidden", display: "flex", flexDirection: "column", gap: 2 }}>
        <div
          style={{
            fontSize: 12,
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
            <FaPlay size={9} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
          ) : (
            <FaPause size={9} color="#888" style={{ flexShrink: 0 }} />
          )}
          <span>{displayTitle}</span>
        </div>
        {artist && (
          <div
            style={{
              fontSize: 10,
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

function renderOverlayLyricRow(params: {
  display: ReturnType<typeof computeLyricDisplay>;
  isPlaying: boolean;
  animationsSuspended: boolean;
}) {
  const { display, isPlaying, animationsSuspended } = params;
  const {
    displayLyricText,
    lyricDisplayKey,
    hasActiveLine,
    activeRomanized,
    showDualRomanized,
    showSingleRomanized,
  } = display;
  const rowMetrics = showDualRomanized
    ? { minHeight: 32, lineHeight: "16px", fontSize: 12 }
    : showSingleRomanized
      ? { height: 20, lineHeight: "20px", fontSize: 12 }
      : { height: 18, lineHeight: "18px", fontSize: 11 };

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
                fontSize: 12,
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

function buildOverlayPosStyle(params: {
  position: string;
  accent: ReturnType<typeof useAccentTheme>["accent"];
  animationsSuspended: boolean;
  isVisible: boolean;
}): React.CSSProperties {
  const { position, accent, animationsSuspended, isVisible } = params;
  const isTop = position.includes("top");
  const isLeft = position.includes("left");
  return {
    ...getSemanticThemeVars(),
    ...getThemeCssVars(accent, animationsSuspended),
    position: "fixed",
    zIndex: 9999,
    pointerEvents: "none",
    margin: 16,
    top: isTop ? 16 : undefined,
    bottom: !isTop ? 16 : undefined,
    left: isLeft ? 16 : undefined,
    right: !isLeft ? 16 : undefined,
    background: "var(--deckify-bg, rgba(18, 18, 18, 0.88))",
    backdropFilter: "blur(12px)",
    border: "1px solid rgba(255, 255, 255, 0.12)",
    borderRadius: 10,
    padding: "8px 12px",
    display: "flex",
    flexDirection: "column",
    gap: 6,
    boxShadow: "0 8px 24px rgba(0, 0, 0, 0.6)",
    color: "var(--deckify-text, #fff)",
    maxWidth: 320,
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
        art: track.artwork_url || track.image_url,
        displayTitle,
        artist: track.artist,
        isPlaying,
      })}
      {lyricsEnabled &&
        renderOverlayLyricRow({ display: lyricDisplay, isPlaying, animationsSuspended })}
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
};

export const DeckifyOverlay: FC<DeckifyOverlayProps> = (rawProps) => {
  const props = { ...DEFAULT_OVERLAY_PROPS, ...rawProps };
  const {
    track, isPlaying, position, visible, autoHide, autoHideDurationMs,
    showProgress, positionMs, durationMs, lyricsEnabled, lyricsOffsetMs,
    trackLyricsOffsetMs, sinkLatencyOffsetMs, romanizeOverlayEnabled, romanizeDisplayStyle,
    syncedLyrics, lyricsLoaded, onVisibilityChange, featureStatuses,
  } = props;
  const effectiveRomanizeOverlayEnabled =
    romanizeOverlayEnabled && isFeatureActive(featureStatuses, "romanize");
  const { accent, animationsSuspended } = useAccentTheme();
  const isVisible = useOverlayVisibility({
    track, isPlaying, visible, autoHide, autoHideDurationMs, onVisibilityChange,
  });
  const activeLineIndex = useOverlayActiveLyric({
    track, isPlaying, positionMs, lyricsEnabled, lyricsOffsetMs, trackLyricsOffsetMs, sinkLatencyOffsetMs, syncedLyrics,
  });

  if (!track?.name) return null;

  const lyricDisplay = computeLyricDisplay({
    syncedLyrics,
    lyricsLoaded,
    activeLineIndex,
    effectiveRomanizeOverlayEnabled,
    romanizeDisplayStyle,
  });
  const posStyle = buildOverlayPosStyle({ position, accent, animationsSuspended, isVisible });

  return (
    <div style={posStyle} className="deckify-ingame-overlay">
      {renderOverlayCardBody({
        track,
        isPlaying,
        lyricsEnabled,
        animationsSuspended,
        lyricDisplay,
        showProgress,
        positionMs,
        durationMs,
      })}
    </div>
  );
};

export default DeckifyOverlay;
