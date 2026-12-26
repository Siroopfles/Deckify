import { FC, useCallback, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { FaHeart, FaPause, FaPlay, FaQrcode, FaRegHeart, FaSignOutAlt, FaStepBackward, FaStepForward } from "react-icons/fa";
import { FeatureStatus, JamSessionStatus, StatusResponse, TrackItem, TvVisualizerStyle, ViewMode } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { isValidCanvasUrl } from "../../shared/components/imagePipeline";
export { isValidCanvasUrl };
import { DeckifyPillButton, InteractiveRow, RoundBtn } from "../../shared/components/InteractiveRow";
import { ProgressScrubBar } from "../../features/playback/NowPlayingTab";

import { BURNIN_GUARD_IDLE_MS, CLAMP_2_LINES, ELLIPSIS_ROW_TEXT, SpectrumVisualizer, getVisualizerStyleLabel } from "./tvShared";

export function useBurnInGuard(enabled: boolean) {
  const [isIdleDimmed, setIsIdleDimmed] = useState(false);
  const idleTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const resetIdleTimer = useCallback(() => {
    setIsIdleDimmed(false);
    if (idleTimerRef.current !== null) {
      clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
    if (!enabled) return;
    idleTimerRef.current = setTimeout(() => setIsIdleDimmed(true), BURNIN_GUARD_IDLE_MS);
  }, [enabled]);

  useEffect(() => {
    resetIdleTimer();
    const events = ["keydown", "pointerdown", "mousemove", "focusin"] as const;
    /* v8 ignore start -- SSR/non-browser window guard */
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      events.forEach((ev) => window.addEventListener(ev, resetIdleTimer));
    }
    /* v8 ignore stop -- end SSR/non-browser window guard */
    return () => {
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      /* v8 ignore start -- SSR/non-browser window guard */
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
      }
      /* v8 ignore stop -- end SSR/non-browser window guard */
    };
  }, [resetIdleTimer]);

  return { isIdleDimmed, resetIdleTimer };
}

interface TvTopBarProps {
  romanizeEnabled: boolean;
  visualizerEnabled: boolean;
  visualizerStyle: TvVisualizerStyle;
  romanizeActive?: boolean;
  spectrumActive?: boolean;
  jamSession?: JamSessionStatus | null;
  onToggleRomanize: () => void;
  onToggleVisualizer: () => void;
  onCycleVisualizerStyle: () => void;
  onOpenJamModal: () => void;
  onExitTvMode: () => void;
  activeTab?: ViewMode;
  featureStatuses?: FeatureStatus[];
  canvasEnabled?: boolean;
  canvasUrl?: string | null;
}

export const TvTopBar: FC<TvTopBarProps> = ({
  romanizeEnabled,
  visualizerEnabled,
  visualizerStyle,
  romanizeActive = true,
  spectrumActive = true,
  jamSession,
  onToggleRomanize,
  onToggleVisualizer,
  onCycleVisualizerStyle,
  onOpenJamModal,
  onExitTvMode,
}) => {
  const jamActive = Boolean(jamSession?.active);
  const guestCount = typeof jamSession?.guest_count === "number" ? jamSession.guest_count : 0;
  const jamLabel = jamActive ? (guestCount > 0 ? `Jam Active · ${guestCount}` : "Jam Active") : "Jam QR";

  return (
    <Focusable
      data-testid="tv-top-bar"
      flow-children="horizontal"
      style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, flexWrap: "wrap", flexShrink: 0 }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        {romanizeActive && (
          <DeckifyPillButton data-testid="tv-romanize-btn" active={romanizeEnabled} onClick={onToggleRomanize}>
            Romanize
          </DeckifyPillButton>
        )}
        {spectrumActive && (
          <>
            <DeckifyPillButton data-testid="tv-visualizer-btn" active={visualizerEnabled} onClick={onToggleVisualizer}>
              Visualizer
            </DeckifyPillButton>
            <DeckifyPillButton data-testid="tv-style-btn" onClick={onCycleVisualizerStyle}>
              {getVisualizerStyleLabel(visualizerStyle)}
            </DeckifyPillButton>
          </>
        )}
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <DeckifyPillButton data-testid="tv-jam-btn" active={jamActive} onClick={onOpenJamModal}>
          <FaQrcode size={13} />
          <span>{jamLabel}</span>
        </DeckifyPillButton>
        <DeckifyPillButton data-testid="tv-exit-btn" onClick={onExitTvMode}>
          <FaSignOutAlt size={13} />
          <span>Exit TV Mode</span>
        </DeckifyPillButton>
      </div>
    </Focusable>
  );
};

const TvEmptyLeftPane: FC = () => (
  <div
    data-testid="tv-left-pane"
    style={{
      flex: 1,
      minWidth: 0,
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
      gap: 24,
      textAlign: "center",
      padding: 16,
    }}
  >
    <DeckifyImage src={null} width={260} height={260} style={{ borderRadius: 16 }} />
    <div style={{ display: "flex", flexDirection: "column", gap: 8, maxWidth: 420 }}>
      <h2 style={{ fontSize: 24, fontWeight: 700, lineHeight: 1.2, margin: 0, color: "#FFFFFF" }}>
        Nothing Playing
      </h2>
      <p style={{ fontSize: 18, fontWeight: 400, lineHeight: 1.5, margin: 0, color: "rgba(255,255,255,0.68)" }}>
        Start playback from your library or another Spotify Connect device to display 10-foot art and lyrics.
      </p>
    </div>
  </div>
);

interface TvTransportBarProps {
  isPlaying: boolean;
  isLiked: boolean;
  trackId?: string;
  onControl: (action: "play_pause" | "next" | "previous") => void;
  onToggleLike: (trackId?: string) => void;
}

const TvTransportBar: FC<TvTransportBarProps> = ({ isPlaying, isLiked, trackId, onControl, onToggleLike }) => (
  <Focusable
    data-testid="tv-transport-bar"
    flow-children="horizontal"
    style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 16 }}
  >
    <RoundBtn size={48} aria-label="Previous track" onClick={() => onControl("previous")}>
      <FaStepBackward size={18} />
    </RoundBtn>
    <RoundBtn size={56} accent data-testid="tv-play-pause-btn" aria-label={isPlaying ? "Pause" : "Play"} onClick={() => onControl("play_pause")}>
      {isPlaying ? <FaPause size={22} /> : <FaPlay size={22} />}
    </RoundBtn>
    <RoundBtn size={48} aria-label="Next track" onClick={() => onControl("next")}>
      <FaStepForward size={18} />
    </RoundBtn>
    <RoundBtn size={48} active={isLiked} aria-label={isLiked ? "Unlike track" : "Like track"} onClick={() => onToggleLike(trackId)}>
      {isLiked ? <FaHeart size={18} /> : <FaRegHeart size={18} />}
    </RoundBtn>
  </Focusable>
);

interface TvLeftPaneProps {
  status: StatusResponse | null;
  currentPositionMs: number;
  clockController?: unknown;
  visualizerEnabled: boolean;
  visualizerStyle: TvVisualizerStyle;
  animationsSuspended: boolean;
  canvasUrl?: string | null;
  onCanvasError?: () => void;
  onControl: (action: "play_pause" | "next" | "previous") => void;
  onToggleLike: (trackId?: string) => void;
  onSeek: (timeMs: number) => void;
  onSeekDelta?: (seconds: number) => void;
}

function getTrackDisplayMeta(params: {
  status: StatusResponse | null;
  track: NonNullable<StatusResponse["track"]>;
  currentPositionMs: number;
  onSeek: (timeMs: number) => void;
  onSeekDelta?: (seconds: number) => void;
}) {
  const { status, track, currentPositionMs, onSeek, onSeekDelta } = params;
  return {
    isPlaying: Boolean(status?.is_playing),
    isLiked: Boolean(status?.is_liked ?? track.is_liked),
    trackId: track.track_id || track.id,
    durationMs: track.duration_ms || status?.duration_ms || 0,
    handleSeekDelta: onSeekDelta ?? ((sec: number) => onSeek(Math.max(0, currentPositionMs + sec * 1000))),
  };
}

function renderTvArtworkOrCanvas(params: {
  showCanvasVideo: boolean;
  canvasUrl?: string | null;
  artworkSrc?: string | null;
  onCanvasError?: () => void;
}) {
  const { showCanvasVideo, canvasUrl, artworkSrc, onCanvasError } = params;
  const artBoxStyle: React.CSSProperties = {
    borderRadius: 16,
    boxShadow: "0 0 48px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.32), 0 16px 40px rgba(0,0,0,0.6)",
    flexShrink: 0,
  };
  if (showCanvasVideo && canvasUrl) {
    return (
      <video
        data-testid="tv-canvas-video"
        src={canvasUrl}
        width={260}
        height={260}
        muted
        loop
        autoPlay
        playsInline
        onError={onCanvasError}
        style={{ width: 260, height: 260, objectFit: "cover", ...artBoxStyle }}
      />
    );
  }
  return <DeckifyImage src={artworkSrc} width={260} height={260} style={artBoxStyle} />;
}

export const TvLeftPane: FC<TvLeftPaneProps> = ({
  status,
  currentPositionMs,
  clockController,
  visualizerEnabled,
  visualizerStyle,
  animationsSuspended,
  canvasUrl,
  onCanvasError,
  onControl,
  onToggleLike,
  onSeek,
  onSeekDelta,
}) => {
  const track = status?.track_meta ?? status?.track ?? null;
  if (!track) return <TvEmptyLeftPane />;

  const { isPlaying, isLiked, trackId, durationMs, handleSeekDelta } = getTrackDisplayMeta({
    status,
    track,
    currentPositionMs,
    onSeek,
    onSeekDelta,
  });

  // APP-22: exact Spotify Canvas CDN allowlist, not any https:// origin.
  const showCanvasVideo = Boolean(
    canvasUrl && isValidCanvasUrl(canvasUrl) && !animationsSuspended,
  );

  return (
    <div
      data-testid="tv-left-pane"
      style={{
        flex: 1,
        minWidth: 0,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 20,
        padding: "8px 16px",
      }}
    >
      {renderTvArtworkOrCanvas({
        showCanvasVideo,
        canvasUrl,
        artworkSrc: track.artwork_url || track.image_url,
        onCanvasError,
      })}
      {visualizerStyle !== "bottom_strip" && (
        <div style={{ width: "100%", maxWidth: 360 }}>
          <SpectrumVisualizer
            isPlaying={isPlaying}
            enabled={visualizerEnabled}
            styleMode={visualizerStyle}
            animationsSuspended={animationsSuspended}
          />
        </div>
      )}
      <div style={{ width: "100%", textAlign: "center", minWidth: 0 }}>
        <div style={{ ...CLAMP_2_LINES, fontSize: 32, fontWeight: 700, lineHeight: 1.2, color: "#FFFFFF", marginBottom: 4 }}>
          {track.name}
        </div>
        <div style={{ ...CLAMP_2_LINES, fontSize: 18, fontWeight: 400, lineHeight: 1.5, color: "rgba(255,255,255,0.75)" }}>
          {track.artist}
        </div>
      </div>
      <div style={{ width: "100%", maxWidth: 440 }}>
        <ProgressScrubBar durationMs={durationMs} currentPositionMs={currentPositionMs} clockController={clockController} handleSeekDelta={handleSeekDelta} onSeekPlayback={onSeek} />
      </div>
      <TvTransportBar isPlaying={isPlaying} isLiked={isLiked} trackId={trackId} onControl={onControl} onToggleLike={onToggleLike} />
    </div>
  );
};

interface TvUpNextPaneProps {
  visibleQueue: TrackItem[];
  fullHeight: boolean;
  onPlayQueueItem: (track: TrackItem, index: number) => void;
}

export const TvUpNextPane: FC<TvUpNextPaneProps> = ({ visibleQueue, fullHeight, onPlayQueueItem }) => (
  <div
    data-testid="tv-up-next-pane"
    style={{
      flex: fullHeight ? 1 : "0 0 40%",
      minHeight: 0,
      minWidth: 0,
      background: "#1C1C1C",
      borderRadius: 16,
      padding: 16,
      display: "flex",
      flexDirection: "column",
      gap: 8,
      overflowY: "auto",
    }}
  >
    <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.2, letterSpacing: "0.08em", textTransform: "uppercase", color: "rgba(255,255,255,0.68)", flexShrink: 0 }}>
      Up Next
    </div>
    {visibleQueue.length === 0 ? (
      <div style={{ fontSize: 14, fontWeight: 400, color: "rgba(255,255,255,0.5)", padding: "8px 0" }}>
        Queue is empty
      </div>
    ) : (
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        {visibleQueue.map((item, idx) => (
          <InteractiveRow
            /* v8 ignore start -- defensive fallback key to array index */
            key={item._rowKey || item.uri || item.id || idx}
            /* v8 ignore stop -- end defensive fallback key to array index */
            data-testid="tv-up-next-row"
            onClick={() => onPlayQueueItem(item, idx)}
            style={{ padding: "8px 12px", borderRadius: 8, display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 2, minWidth: 0 }}
          >
            <span style={{ ...ELLIPSIS_ROW_TEXT, width: "100%", fontSize: 18, fontWeight: 400, color: "#FFFFFF" }}>
              {item.name || "Unknown Track"}
            </span>
            <span style={{ ...ELLIPSIS_ROW_TEXT, width: "100%", fontSize: 14, fontWeight: 400, opacity: 0.65 }}>
              {item.artist || ""}
            </span>
          </InteractiveRow>
        ))}
      </Focusable>
    )}
  </div>
);
