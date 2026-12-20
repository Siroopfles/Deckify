import { CSSProperties, FC, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import {
  FaHeart,
  FaPause,
  FaPlay,
  FaQrcode,
  FaRegHeart,
  FaSignOutAlt,
  FaStepBackward,
  FaStepForward,
} from "react-icons/fa";
import {
  FeatureStatus,
  JamSessionStatus,
  SpectrumBandsEvent,
  StatusResponse,
  SyncedLine,
  TrackItem,
  TvVisualizerStyle,
  ViewMode,
  isFeatureActive,
} from "../../contracts/types";
import { useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { isValidCanvasUrl } from "../../shared/components/imagePipeline";

export { isValidCanvasUrl };
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { SkeletonLyrics } from "../../shared/components/SkeletonLoader";
import { DeckifyPillButton, InteractiveRow, RoundBtn } from "../../shared/components/InteractiveRow";
import { ProgressScrubBar } from "../../features/playback/NowPlayingTab";
import { useClockPosition, type PlaybackClockController } from "../../shared/hooks/usePlaybackClock";
import { useTranslation } from "../../i18n";
import { rpcClient } from "../../core/rpcClient";
import {
  type KlyricWord,
  buildLyricLineKey,
  matchTlyricLine,
  parseKlyric,
  parseTlyric,
  readKlyricWords,
  readTranslationText,
} from "../../features/playback/lyricsParsing";

const BAND_COUNT = 16;
const IDLE_SCALE = 0.04;
const BURNIN_GUARD_IDLE_MS = 5 * 60 * 1000;

const CLAMP_2_LINES: CSSProperties = {
  display: "-webkit-box",
  WebkitLineClamp: 2,
  WebkitBoxOrient: "vertical",
  overflow: "hidden",
  textOverflow: "ellipsis",
  minWidth: 0,
};

const ELLIPSIS_ROW_TEXT: CSSProperties = {
  minWidth: 0,
  whiteSpace: "nowrap",
  overflow: "hidden",
  textOverflow: "ellipsis",
};

const STATUS_PILL_STYLE: CSSProperties = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  padding: "4px 12px",
  borderRadius: 999,
  background: "#1C1C1C",
  color: "rgba(255,255,255,0.75)",
  fontSize: 14,
  fontWeight: 700,
  lineHeight: 1.2,
};

export interface TvSplitViewProps {
  status: StatusResponse | null;
  currentPositionMs: number;
  clockController?: unknown;
  trackOffsetMs?: number;
  queueTracks: TrackItem[];
  syncedLyrics: SyncedLine[];
  plainLyrics?: string | null;
  plainRomanizedLines?: (string | null)[] | null;
  klyricRaw?: string | null;
  tlyricRaw?: string | null;
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
  loadingLyrics?: boolean;
  currentLineIndex: number;
  romanizeEnabled: boolean;
  romanizeDisplayStyle?: "dual" | "romanized_only";
  visualizerEnabled: boolean;
  visualizerStyle: TvVisualizerStyle;
  burnInGuardEnabled: boolean;
  jamSession?: JamSessionStatus | null;
  onControl: (action: "play_pause" | "next" | "previous") => void;
  onToggleLike: (trackId?: string) => void;
  onSeek: (timeMs: number) => void;
  onSeekDelta?: (seconds: number) => void;
  onPlayQueueItem: (track: TrackItem, index: number) => void;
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

function getVisualizerStyleLabel(style: TvVisualizerStyle): string {
  if (style === "bottom_strip") return "Bottom Strip";
  if (style === "mirrored_bars") return "Mirrored Bars";
  return "Left Bars";
}

function normalizeBands(input: unknown): number[] {
  if (!Array.isArray(input)) return new Array<number>(BAND_COUNT).fill(0);
  const out = new Array<number>(BAND_COUNT).fill(0);
  for (let i = 0; i < BAND_COUNT; i++) {
    const val = Number(input[i]);
    out[i] = Number.isFinite(val) ? Math.max(0, Math.min(1, val)) : 0;
  }
  return out;
}

function getSpectrumGateMessage(
  reason: SpectrumBandsEvent["reason"] | undefined,
  animationsSuspended: boolean,
): string | null {
  if (animationsSuspended || reason === "eco_mode") {
    return "Eco-Mode active";
  }
  if (reason === "remote_device" || reason === "parec_unavailable") {
    return "Remote device — local spectrum off";
  }
  return null;
}

const SPECTRUM_ACTIVE_THROTTLE_MS = 16;
const SPECTRUM_ECO_THROTTLE_MS = 66;

interface UseSpectrumBandsOptions {
  enabled: boolean;
  isPlaying: boolean;
  animationsSuspended: boolean;
}

function useSpectrumBands({ enabled, isPlaying, animationsSuspended }: UseSpectrumBandsOptions) {
  const [bands, setBands] = useState<number[]>(() => new Array<number>(BAND_COUNT).fill(0));
  const [spectrumReason, setSpectrumReason] = useState<SpectrumBandsEvent["reason"] | undefined>(undefined);
  const lastUpdateRef = useRef<number>(0);

  useEffect(() => {
    if (!enabled || !isPlaying || animationsSuspended) {
      setSpectrumReason(undefined);
      return;
    }
    if (typeof document !== "undefined" && document.hidden) return;
    if (typeof addEventListener !== "function" || typeof removeEventListener !== "function") return;

    let minIntervalMs = SPECTRUM_ACTIVE_THROTTLE_MS;
    const handler = (payload: SpectrumBandsEvent) => {
      if (!payload) return;
      if (typeof document !== "undefined" && document.hidden) return;
      const now = Date.now();
      if (payload.reason === "eco_mode") {
        minIntervalMs = SPECTRUM_ECO_THROTTLE_MS;
      }
      if (payload.reason !== undefined) {
        setSpectrumReason(payload.reason);
      }
      if (Array.isArray(payload.bands)) {
        if (now - lastUpdateRef.current < minIntervalMs) return;
        lastUpdateRef.current = now;
        setBands(normalizeBands(payload.bands));
      }
    };

    const handleVisibilityChange = () => {
      if (typeof document !== "undefined" && document.hidden) {
        setBands(new Array<number>(BAND_COUNT).fill(0));
      }
    };

    addEventListener("spectrum_bands", handler);
    if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
      document.addEventListener("visibilitychange", handleVisibilityChange);
    }
    return () => {
      removeEventListener("spectrum_bands", handler);
      if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
        document.removeEventListener("visibilitychange", handleVisibilityChange);
      }
    };
  }, [enabled, isPlaying, animationsSuspended]);

  return { bands, spectrumReason };
}

function useBurnInGuard(enabled: boolean) {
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
    if (typeof window !== "undefined" && typeof window.addEventListener === "function") {
      events.forEach((ev) => window.addEventListener(ev, resetIdleTimer));
    }
    return () => {
      if (idleTimerRef.current !== null) {
        clearTimeout(idleTimerRef.current);
        idleTimerRef.current = null;
      }
      if (typeof window !== "undefined" && typeof window.removeEventListener === "function") {
        events.forEach((ev) => window.removeEventListener(ev, resetIdleTimer));
      }
    };
  }, [resetIdleTimer]);

  return { isIdleDimmed, resetIdleTimer };
}

interface SpectrumVisualizerProps {
  isPlaying: boolean;
  enabled: boolean;
  styleMode: TvVisualizerStyle;
  animationsSuspended: boolean;
}

const SpectrumVisualizer: FC<SpectrumVisualizerProps> = ({
  isPlaying,
  enabled,
  styleMode,
  animationsSuspended,
}) => {
  const { bands, spectrumReason } = useSpectrumBands({
    enabled,
    isPlaying,
    animationsSuspended,
  });

  if (!enabled) return null;

  const gateMsg = getSpectrumGateMessage(spectrumReason, animationsSuspended);
  if (gateMsg) {
    return (
      <div
        data-testid="tv-status-pill"
        style={{ display: "flex", justifyContent: "center", width: "100%", padding: "4px 0" }}
      >
        <span style={STATUS_PILL_STYLE}>{gateMsg}</span>
      </div>
    );
  }

  const isPaused = !isPlaying || spectrumReason === "paused";
  const isMirrored = styleMode === "mirrored_bars";
  const barHeight = styleMode === "bottom_strip" ? 36 : 48;

  return (
    <div
      data-testid="tv-spectrum-container"
      style={{
        width: "100%",
        height: barHeight,
        overflow: "hidden",
        display: "flex",
        alignItems: isMirrored ? "center" : "flex-end",
        gap: 4,
        flexShrink: 0,
      }}
    >
      {bands.map((band, idx) => (
        <div
          key={idx}
          data-testid="spectrum-bar"
          style={{
            flex: 1,
            height: "100%",
            borderRadius: 2,
            background: "var(--deckify-accent, #1DB954)",
            transform: `scaleY(${isPaused ? IDLE_SCALE : Math.max(IDLE_SCALE, band)})`,
            transformOrigin: isMirrored ? "center" : "bottom",
            willChange: "transform",
            transition: "transform 65ms linear",
          }}
        />
      ))}
    </div>
  );
};

function renderDualLyricText(
  text: string,
  romanized: string | null | undefined,
  romanizeEnabled: boolean,
  displayStyle: "dual" | "romanized_only",
) {
  if (!romanizeEnabled || !romanized) return <span>{text}</span>;
  if (displayStyle === "romanized_only") return <span>{romanized}</span>;
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4, minWidth: 0 }}>
      <span style={{ overflowWrap: "anywhere", wordBreak: "break-word" }}>{text}</span>
      <span
        style={{
          fontSize: 18,
          fontWeight: 400,
          opacity: 0.75,
          lineHeight: 1.4,
          overflowWrap: "anywhere",
          wordBreak: "break-word",
        }}
      >
        {romanized}
      </span>
    </div>
  );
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

const TvTopBar: FC<TvTopBarProps> = ({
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

const TvLeftPane: FC<TvLeftPaneProps> = ({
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
      {showCanvasVideo && canvasUrl ? (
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
          style={{
            width: 260,
            height: 260,
            borderRadius: 16,
            objectFit: "cover",
            boxShadow: "0 0 48px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.32), 0 16px 40px rgba(0,0,0,0.6)",
            flexShrink: 0,
          }}
        />
      ) : (
        <DeckifyImage
          src={track.artwork_url || track.image_url}
          width={260}
          height={260}
          style={{
            borderRadius: 16,
            boxShadow: "0 0 48px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.32), 0 16px 40px rgba(0,0,0,0.6)",
            flexShrink: 0,
          }}
        />
      )}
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

interface TvLyricsSectionProps {
  syncedLyrics: SyncedLine[];
  plainLyrics?: string | null;
  plainRomanizedLines?: (string | null)[] | null;
  klyricRaw?: string | null;
  tlyricRaw?: string | null;
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
  loadingLyrics?: boolean;
  currentLineIndex: number;
  currentPositionMs?: number;
  clockController?: unknown;
  trackOffsetMs?: number;
  romanizeEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
  animationsSuspended: boolean;
}

function computeEffectiveLineIndex(params: {
  syncedLyrics: SyncedLine[];
  currentLineIndex: number;
  clockController: unknown;
  livePositionMs: number;
  trackOffsetMs: number;
}): number {
  const { syncedLyrics, currentLineIndex, clockController, livePositionMs, trackOffsetMs } = params;
  if (!clockController || syncedLyrics.length === 0) return currentLineIndex;
  const effectivePosMs = livePositionMs - trackOffsetMs;
  let idx = -1;
  for (let i = 0; i < syncedLyrics.length; i++) {
    if (effectivePosMs >= syncedLyrics[i].time_ms) idx = i;
    else break;
  }
  return idx;
}

const TV_LYRICS_PANE_STYLE: CSSProperties = {
  flex: "1 1 60%",
  minHeight: 0,
  minWidth: 0,
  background: "var(--deckify-surface, #1C1C1C)",
  borderRadius: 16,
  padding: 16,
  overflowY: "auto",
  overflowX: "hidden",
  display: "flex",
  flexDirection: "column",
  gap: 12,
};

function renderTvKaraokeWords(words: KlyricWord[], effectivePosMs: number) {
  return (
    <span>
      {words.map((word, idx) => {
        const endMs = word.start_ms + Math.max(0, word.duration_ms);
        const isDone = effectivePosMs >= endMs;
        const isActive = effectivePosMs >= word.start_ms && effectivePosMs < endMs;
        const color = isDone || isActive
          ? "var(--deckify-accent, #1DB954)"
          : "var(--deckify-text, #FFFFFF)";
        return (
          <span
            key={`${word.start_ms}-${word.text}-${idx}`}
            data-testid="tv-klyric-word"
            style={{
              color,
              opacity: isDone || isActive ? 1 : 0.72,
            }}
          >
            {word.text}
          </span>
        );
      })}
    </span>
  );
}

const TvLyricsSection: FC<TvLyricsSectionProps> = ({
  syncedLyrics,
  plainLyrics,
  plainRomanizedLines,
  klyricRaw,
  tlyricRaw,
  karaokeEnabled = true,
  translationEnabled = true,
  loadingLyrics,
  currentLineIndex,
  currentPositionMs = 0,
  clockController,
  trackOffsetMs = 0,
  romanizeEnabled,
  romanizeDisplayStyle,
  animationsSuspended,
}) => {
  const livePositionMs = useClockPosition(
    clockController as Pick<PlaybackClockController, "positionMs" | "subscribe"> | null | undefined,
    currentPositionMs,
  );
  const parsedKlyricLines = useMemo(
    () => (klyricRaw ? parseKlyric(klyricRaw) : []),
    [klyricRaw],
  );
  const effectiveSyncedLyrics: SyncedLine[] = useMemo(
    () =>
      syncedLyrics.length > 0
        ? syncedLyrics
        : parsedKlyricLines.map((k) => ({ time_ms: k.timeMs, text: k.text, words: k.words }) as unknown as SyncedLine),
    [syncedLyrics, parsedKlyricLines],
  );
  const tlyricLines = useMemo(
    () => (tlyricRaw ? parseTlyric(tlyricRaw) : []),
    [tlyricRaw],
  );
  const effectivePosMs = livePositionMs - trackOffsetMs;
  const effectiveLineIndex = computeEffectiveLineIndex({
    syncedLyrics: effectiveSyncedLyrics,
    currentLineIndex,
    clockController,
    livePositionMs,
    trackOffsetMs,
  });

  const activeLineRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const el = activeLineRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ block: "center", behavior: animationsSuspended ? "auto" : "smooth" });
    }
  }, [effectiveLineIndex, animationsSuspended]);

  const hasSynced = effectiveSyncedLyrics.length > 0;
  const plainLines = !hasSynced && plainLyrics ? plainLyrics.split("\n") : [];

  return (
    <div data-testid="tv-lyrics-pane" tabIndex={0} style={TV_LYRICS_PANE_STYLE}>
      {loadingLyrics && !hasSynced && plainLines.length === 0 && (
        <SkeletonLyrics />
      )}
      {effectiveSyncedLyrics.map((line, idx) => {
        const isCurrent = idx === effectiveLineIndex;
        const inlineWords = readKlyricWords(line);
        const matchedKlyric =
          karaokeEnabled && isCurrent && inlineWords.length === 0 && parsedKlyricLines.length > 0
            ? parsedKlyricLines.find((k) => Math.abs(k.timeMs - line.time_ms) <= 1500)
            : undefined;
        const words = karaokeEnabled && isCurrent && inlineWords.length > 0
          ? inlineWords
          : matchedKlyric?.words?.length
            ? matchedKlyric.words
            : [];
        const showDualRomanized = Boolean(
          romanizeEnabled && line.romanized && romanizeDisplayStyle !== "romanized_only",
        );
        const translation = translationEnabled
          ? (readTranslationText(line) ?? (tlyricLines.length > 0 ? matchTlyricLine(tlyricLines, line.time_ms) : null))
          : null;
        return (
          <div
            key={buildLyricLineKey(line.time_ms, line.text, idx)}
            ref={isCurrent ? activeLineRef : undefined}
            data-active={isCurrent ? "true" : "false"}
            className={isCurrent ? "deckify-lyric-line deckify-lyric-line-active" : "deckify-lyric-line"}
            style={{
              fontSize: isCurrent ? "calc(24px * var(--deckify-scale, 1))" : "calc(18px * var(--deckify-scale, 1))",
              fontWeight: isCurrent ? 700 : 400,
              lineHeight: isCurrent ? 1.2 : 1.5,
              color: isCurrent ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text-muted, rgba(255,255,255,0.62))",
              overflowWrap: "anywhere",
              wordBreak: "break-word",
            }}
          >
            {words.length > 0 ? (
              <>
                {renderTvKaraokeWords(words, effectivePosMs)}
                {showDualRomanized && (
                  <div
                    data-testid="tv-romanized-line"
                    className="deckify-lyric-romanized"
                    style={{
                      fontSize: "0.72em",
                      fontWeight: 400,
                      opacity: 0.78,
                      lineHeight: 1.3,
                      marginTop: 2,
                    }}
                  >
                    {line.romanized}
                  </div>
                )}
              </>
            ) : (
              renderDualLyricText(line.text, line.romanized, romanizeEnabled, romanizeDisplayStyle)
            )}
            {translation && (
              <div
                data-testid="tv-tlyric-line"
                className="deckify-lyric-translation"
                style={{
                  fontSize: "0.78em",
                  fontWeight: 400,
                  color: "var(--deckify-text-muted, rgba(255,255,255,0.62))",
                  marginTop: 2,
                }}
              >
                {translation}
              </div>
            )}
          </div>
        );
      })}
      {plainLines.map((line, idx) => (
        <div
          key={buildLyricLineKey(idx, line, idx)}
          className="deckify-lyric-line"
          style={{
            fontSize: "calc(18px * var(--deckify-scale, 1))",
            fontWeight: 400,
            lineHeight: 1.5,
            color: "rgba(255,255,255,0.82)",
            overflowWrap: "anywhere",
            wordBreak: "break-word",
          }}
        >
          {renderDualLyricText(line, plainRomanizedLines?.[idx], romanizeEnabled, romanizeDisplayStyle)}
        </div>
      ))}
    </div>
  );
};

interface TvUpNextPaneProps {
  visibleQueue: TrackItem[];
  fullHeight: boolean;
  onPlayQueueItem: (track: TrackItem, index: number) => void;
}

const TvUpNextPane: FC<TvUpNextPaneProps> = ({ visibleQueue, fullHeight, onPlayQueueItem }) => (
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
            key={item._rowKey || item.uri || item.id || idx}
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

interface TvRightPaneProps {
  queueTracks: TrackItem[];
  syncedLyrics: SyncedLine[];
  plainLyrics?: string | null;
  plainRomanizedLines?: (string | null)[] | null;
  klyricRaw?: string | null;
  tlyricRaw?: string | null;
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
  loadingLyrics?: boolean;
  currentLineIndex: number;
  currentPositionMs?: number;
  clockController?: unknown;
  trackOffsetMs?: number;
  romanizeEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
  animationsSuspended: boolean;
  onPlayQueueItem: (track: TrackItem, index: number) => void;
}

const TvRightPane: FC<TvRightPaneProps> = ({
  queueTracks,
  syncedLyrics,
  plainLyrics,
  plainRomanizedLines,
  klyricRaw,
  tlyricRaw,
  karaokeEnabled,
  translationEnabled,
  loadingLyrics,
  currentLineIndex,
  currentPositionMs,
  clockController,
  trackOffsetMs,
  romanizeEnabled,
  romanizeDisplayStyle,
  animationsSuspended,
  onPlayQueueItem,
}) => {
  const hasLyrics =
    syncedLyrics.length > 0 ||
    Boolean(klyricRaw && klyricRaw.trim()) ||
    Boolean(plainLyrics && plainLyrics.trim());
  const showLyricsRegion = Boolean(loadingLyrics) || hasLyrics;
  const visibleQueue = queueTracks.slice(0, showLyricsRegion ? 4 : 10);

  return (
    <div data-testid="tv-right-pane" style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column", gap: 16 }}>
      {showLyricsRegion && (
        <TvLyricsSection
          syncedLyrics={syncedLyrics}
          plainLyrics={plainLyrics}
          plainRomanizedLines={plainRomanizedLines}
          klyricRaw={klyricRaw}
          tlyricRaw={tlyricRaw}
          karaokeEnabled={karaokeEnabled}
          translationEnabled={translationEnabled}
          loadingLyrics={loadingLyrics}
          currentLineIndex={currentLineIndex}
          currentPositionMs={currentPositionMs}
          clockController={clockController}
          trackOffsetMs={trackOffsetMs}
          romanizeEnabled={romanizeEnabled}
          romanizeDisplayStyle={romanizeDisplayStyle}
          animationsSuspended={animationsSuspended}
        />
      )}
      <TvUpNextPane visibleQueue={visibleQueue} fullHeight={!showLyricsRegion} onPlayQueueItem={onPlayQueueItem} />
    </div>
  );
};

export const TvSplitView: FC<TvSplitViewProps> = (props) => {
  const {
    status, currentPositionMs, clockController, trackOffsetMs, queueTracks, syncedLyrics, plainLyrics,
    plainRomanizedLines, klyricRaw, tlyricRaw, karaokeEnabled, translationEnabled, loadingLyrics = false, currentLineIndex,
    romanizeEnabled, romanizeDisplayStyle = "dual", visualizerEnabled,
    visualizerStyle, burnInGuardEnabled, jamSession, onControl, onToggleLike,
    onSeek, onSeekDelta, onPlayQueueItem, onToggleRomanize, onToggleVisualizer,
    onCycleVisualizerStyle, onOpenJamModal, onExitTvMode, activeTab, featureStatuses,
    canvasEnabled, canvasUrl: canvasUrlProp,
  } = props;
  const spectrumActive = isFeatureActive(featureStatuses, "spectrum");
  const romanizeActive = isFeatureActive(featureStatuses, "romanize");
  const effectiveVisualizerEnabled = spectrumActive && visualizerEnabled;
  const effectiveRomanizeEnabled = romanizeActive && romanizeEnabled;
  const { animationsSuspended } = useAccentTheme();
  const { isIdleDimmed, resetIdleTimer } = useBurnInGuard(burnInGuardEnabled);
  const { t } = useTranslation();
  const isPlaying = Boolean(status?.is_playing);
  const effectiveCanvasOptIn = Boolean(canvasEnabled ?? status?.settings?.canvas_enabled);
  const activeTrack = status?.track_meta ?? status?.track ?? null;
  const trackUri =
    activeTrack?.uri || (activeTrack?.track_id ? `spotify:track:${activeTrack.track_id}` : "");
  const [fetchedCanvasUrl, setFetchedCanvasUrl] = useState<string | null>(null);
  const [canvasFailed, setCanvasFailed] = useState<boolean>(false);

  useEffect(() => {
    setCanvasFailed(false);
    setFetchedCanvasUrl(null);
  }, [trackUri]);

  useEffect(() => {
    setCanvasFailed(false);
  }, [canvasUrlProp]);

  useEffect(() => {
    if (!effectiveCanvasOptIn || animationsSuspended || canvasUrlProp !== undefined || !trackUri) {
      setFetchedCanvasUrl(null);
      return;
    }
    let cancelled = false;
    rpcClient
      .getTrackCanvas(trackUri)
      .then((res) => {
        if (cancelled) return;
        const url = res?.ok && typeof res.canvas_url === "string" ? res.canvas_url : null;
        setFetchedCanvasUrl(url && isValidCanvasUrl(url) ? url : null);
      })
      .catch(() => {
        if (!cancelled) setFetchedCanvasUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveCanvasOptIn, animationsSuspended, canvasUrlProp, trackUri]);

  const resolvedCanvasUrl =
    effectiveCanvasOptIn && !animationsSuspended && !canvasFailed
      ? (canvasUrlProp !== undefined ? canvasUrlProp : fetchedCanvasUrl)
      : null;

  return (
    <div
      data-testid="tv-split-view"
      data-active-tab={activeTab}
      onKeyDown={(e) => {
        resetIdleTimer();
        if (e.key === "Escape" || e.key === "Backspace") {
          onExitTvMode?.();
        }
      }}
      onPointerDown={resetIdleTimer}
      onFocus={resetIdleTimer}
      style={{
        ...getSemanticThemeVars(),
        width: "100%", height: "100%", background: "var(--deckify-bg, #121212)", color: "var(--deckify-text, #FFFFFF)",
        fontSize: "calc(16px * var(--deckify-scale, 1))",
        padding: 24, boxSizing: "border-box", display: "flex", flexDirection: "column",
        gap: 24, opacity: burnInGuardEnabled && isIdleDimmed ? 0.72 : 1,
        transition: "opacity 800ms ease", overflow: "hidden",
      }}
    >
      <DeckifyErrorBoundary
        mode="card"
        label="TV Split View"
        tryAgainLabel={t("common.tryAgain")}
        errorMessage={t("common.errorLoadSection")}
      >
      <TvTopBar
        romanizeEnabled={effectiveRomanizeEnabled} visualizerEnabled={effectiveVisualizerEnabled}
        visualizerStyle={visualizerStyle} romanizeActive={romanizeActive} spectrumActive={spectrumActive}
        jamSession={jamSession}
        onToggleRomanize={onToggleRomanize} onToggleVisualizer={onToggleVisualizer}
        onCycleVisualizerStyle={onCycleVisualizerStyle} onOpenJamModal={onOpenJamModal}
        onExitTvMode={onExitTvMode}
      />
      <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "row", gap: 32 }}>
        <TvLeftPane
          status={status} currentPositionMs={currentPositionMs} clockController={clockController}
          visualizerEnabled={effectiveVisualizerEnabled} visualizerStyle={visualizerStyle}
          animationsSuspended={animationsSuspended}
          canvasUrl={resolvedCanvasUrl} onCanvasError={() => setCanvasFailed(true)}
          onControl={onControl} onToggleLike={onToggleLike} onSeek={onSeek} onSeekDelta={onSeekDelta}
        />
        <TvRightPane
          queueTracks={queueTracks} syncedLyrics={syncedLyrics} plainLyrics={plainLyrics}
          plainRomanizedLines={plainRomanizedLines} klyricRaw={klyricRaw} tlyricRaw={tlyricRaw}
          karaokeEnabled={karaokeEnabled} translationEnabled={translationEnabled} loadingLyrics={loadingLyrics}
          currentLineIndex={currentLineIndex} currentPositionMs={currentPositionMs}
          clockController={clockController} trackOffsetMs={trackOffsetMs}
          romanizeEnabled={effectiveRomanizeEnabled}
          romanizeDisplayStyle={romanizeDisplayStyle} animationsSuspended={animationsSuspended}
          onPlayQueueItem={onPlayQueueItem}
        />
      </div>
      {spectrumActive && visualizerStyle === "bottom_strip" && (
        <div style={{ width: "100%", flexShrink: 0 }}>
          <SpectrumVisualizer
            isPlaying={isPlaying} enabled={effectiveVisualizerEnabled}
            styleMode={visualizerStyle} animationsSuspended={animationsSuspended}
          />
        </div>
      )}
      </DeckifyErrorBoundary>
    </div>
  );
};
