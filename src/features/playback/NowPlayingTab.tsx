import { FC, useEffect, useMemo, useRef, useState } from "react";
import { Dropdown, Focusable, GamepadButton, GamepadEvent } from "@decky/ui";
import {
  FaSpotify,
  FaRandom,
  FaStepBackward,
  FaPlay,
  FaPause,
  FaStepForward,
  FaRedo,
  FaUndo,
  FaHeart,
  FaRegHeart,
  FaVolumeMute,
  FaVolumeUp,
  FaPlus,
  FaQrcode,
  FaTv,
  FaListUl,
  FaChevronDown,
  FaChevronUp,
  FaMoon,
} from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { useAccentTheme } from "../../core/themeBus";
import { JamSessionStatus, StatusResponse, TrackItem, TrackMeta } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyPillButton, InteractiveRow, RoundBtn, focusHalo, formatMs } from "../../shared/components/InteractiveRow";
import { PlaybackStatusPill, isDegradedFsmState } from "../../shared/components/PlaybackStatusPill";
import { deriveFsmState } from "../../shared/hooks/usePlaybackStatus";
import { getScrubStepMs, useClockPosition, type PlaybackClockController } from "../../shared/hooks/usePlaybackClock";
import { isSpokenContent, PLAYBACK_SPEED_OPTIONS } from "../../shared/utils/playback";

export interface PodcastChapter {
  startMs: number;
  label: string;
  timestampLabel: string;
}

export interface AudioFeatureEntry {
  bpm?: number | null;
  energy?: number | null;
  pitch_class?: number | null;
  mode?: number | null;
  key_standard?: string | null;
  key_camelot?: string | null;
  source?: string;
}

const CHAPTER_LINE_RE =
  /(?:^|\n|\s)(?:\[|\()?((?:\d{1,2}:)?\d{1,2}:\d{2})(?:\]|\))?\s*[-–—:|•]?\s*([^\n]+)/g;

function parseChapterTimestampMs(rawTs: string): number {
  const parts = rawTs.split(":").map((p) => Number(p));
  if (parts.some((n) => !Number.isFinite(n) || n < 0)) return -1;
  if (parts.length === 2) {
    const [min, sec] = parts;
    return sec < 60 ? (min * 60 + sec) * 1000 : -1;
  }
  if (parts.length === 3) {
    const [hr, min, sec] = parts;
    return min < 60 && sec < 60 ? (hr * 3600 + min * 60 + sec) * 1000 : -1;
  }
  return -1;
}

export function parsePodcastChapters(description: string, durationMs: number): PodcastChapter[] {
  if (!description || typeof description !== "string") return [];
  const chaptersByMs = new Map<number, PodcastChapter>();
  CHAPTER_LINE_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = CHAPTER_LINE_RE.exec(description)) !== null) {
    const rawTs = match[1];
    const rawLabel = (match[2] ?? "").trim();
    if (!rawLabel) continue;
    const startMs = parseChapterTimestampMs(rawTs);
    if (startMs < 0 || (durationMs > 0 && startMs >= durationMs)) continue;
    if (!chaptersByMs.has(startMs)) {
      chaptersByMs.set(startMs, { startMs, label: rawLabel, timestampLabel: rawTs });
    }
  }
  const sorted = Array.from(chaptersByMs.values()).sort((a, b) => a.startMs - b.startMs);
  return sorted.length >= 2 ? sorted : [];
}

function getActiveChapter(chapters: PodcastChapter[], positionMs: number): PodcastChapter | null {
  if (chapters.length === 0) return null;
  let active = chapters[0];
  for (let i = 1; i < chapters.length; i++) {
    if (positionMs >= chapters[i].startMs) active = chapters[i];
    else break;
  }
  return active;
}

function extractSpotifyTrackId(track?: TrackMeta | TrackItem | null): string | null {
  if (!track) return null;
  const rawId = typeof track.id === "string" ? track.id.trim() : "";
  if (rawId && /^[A-Za-z0-9]{15,30}$/.test(rawId)) return rawId;
  const rawUri = typeof track.uri === "string" ? track.uri.trim() : "";
  if (rawUri.startsWith("spotify:track:")) {
    const id = rawUri.slice("spotify:track:".length).trim();
    if (/^[A-Za-z0-9]{15,30}$/.test(id)) return id;
  }
  return null;
}

function useTrackAudioFeatures(
  trackId: string | null,
  enabled: boolean,
  isSpoken: boolean,
  allowExternalFallback: boolean,
): AudioFeatureEntry | null {
  const [feature, setFeature] = useState<AudioFeatureEntry | null>(null);

  useEffect(() => {
    if (!enabled || isSpoken || !trackId) {
      setFeature(null);
      return;
    }
    let cancelled = false;
    rpcClient
      .getAudioFeatures([trackId], allowExternalFallback)
      .then((res) => {
        if (cancelled) return;
        const map = res?.features as Record<string, AudioFeatureEntry | undefined> | undefined;
        const entry = map?.[trackId] ?? null;
        setFeature(entry);
      })
      .catch(() => {
        if (!cancelled) setFeature(null);
      });
    return () => {
      cancelled = true;
    };
  }, [trackId, enabled, isSpoken, allowExternalFallback]);

  return feature;
}

const AUDIO_BADGE_STYLE = {
  fontSize: 12,
  fontWeight: 600,
  lineHeight: 1.3,
  fontVariantNumeric: "tabular-nums" as const,
  padding: "4px 8px",
  borderRadius: 6,
  background: "var(--deckify-surface, rgba(255,255,255,0.06))",
  border: "1px solid rgba(255,255,255,0.1)",
  color: "var(--deckify-text-muted, #B8BCBF)",
};

const AudioFeaturesBadgesRow: FC<{
  feature: AudioFeatureEntry | null;
  keyFormat: "standard" | "camelot";
}> = ({ feature, keyFormat }) => {
  const { t } = useTranslation();
  if (!feature) return null;
  const hasBpm = typeof feature.bpm === "number" && Number.isFinite(feature.bpm) && feature.bpm > 0;
  const hasEnergy = typeof feature.energy === "number" && Number.isFinite(feature.energy) && feature.energy >= 0;
  const keyText = keyFormat === "camelot" ? feature.key_camelot : feature.key_standard;
  const hasKey = typeof keyText === "string" && keyText.trim().length > 0;
  if (!hasBpm && !hasEnergy && !hasKey) return null;

  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "center", marginBottom: 12 }}
    >
      {hasBpm && (
        <span data-testid="audio-badge-bpm" style={AUDIO_BADGE_STYLE}>
          {t("audioFeatures.badgeBpm", { bpm: Math.round(feature.bpm as number) })}
        </span>
      )}
      {hasEnergy && (
        <span data-testid="audio-badge-energy" style={AUDIO_BADGE_STYLE}>
          {t("audioFeatures.badgeEnergy", { energy: Math.round((feature.energy as number) * 100) })}
        </span>
      )}
      {hasKey && (
        <span data-testid="audio-badge-key" style={AUDIO_BADGE_STYLE}>
          {t("audioFeatures.badgeKey", { key: keyText as string })}
        </span>
      )}
    </Focusable>
  );
};

const ChapterListRow: FC<{
  chapter: PodcastChapter;
  isCurrent: boolean;
  onSeekPlayback?: (timeMs: number) => void;
}> = ({ chapter, isCurrent, onSeekPlayback }) => (
  <InteractiveRow
    data-testid="chapter-row"
    active={isCurrent}
    onClick={() => onSeekPlayback?.(chapter.startMs)}
    style={{
      minHeight: 36,
      padding: "8px 16px",
      display: "flex",
      alignItems: "center",
      gap: 12,
      borderRadius: 8,
      textAlign: "left",
    }}
  >
    <span
      style={{
        fontSize: 12,
        fontVariantNumeric: "tabular-nums",
        color: "var(--deckify-text-muted, #B8BCBF)",
        flexShrink: 0,
      }}
    >
      {chapter.timestampLabel}
    </span>
    <span
      style={{
        fontSize: 14,
        color: isCurrent ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
        fontWeight: isCurrent ? 600 : 400,
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
        flex: 1,
      }}
    >
      {chapter.label}
    </span>
  </InteractiveRow>
);

const PodcastChaptersSection: FC<{
  chapters: PodcastChapter[];
  positionMs: number;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSeekPlayback?: (timeMs: number) => void;
}> = ({ chapters, positionMs, expanded, onToggleExpanded, onSeekPlayback }) => {
  const { t } = useTranslation();
  if (chapters.length < 2) return null;
  const activeChapter = getActiveChapter(chapters, positionMs);

  return (
    <div style={{ width: "100%", marginBottom: 12, display: "flex", flexDirection: "column", alignItems: "center", gap: 8 }}>
      {activeChapter && (
        <div
          data-testid="current-chapter-label"
          style={{
            fontSize: 12,
            color: "var(--deckify-text-muted, #B8BCBF)",
            maxWidth: "100%",
            overflow: "hidden",
            textOverflow: "ellipsis",
            whiteSpace: "nowrap",
          }}
        >
          <span>{t("chapters.currentPrefix")} </span>
          <span style={{ color: "var(--deckify-accent, #1DB954)", fontWeight: 600 }}>
            {activeChapter.label}
          </span>
        </div>
      )}
      <DeckifyPillButton
        data-testid="chapters-toggle-btn"
        onClick={onToggleExpanded}
        style={{
          minHeight: 36,
          width: "auto",
          padding: "6px 14px",
          fontSize: 12,
          fontWeight: 600,
          display: "inline-flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        <FaListUl size={11} />
        <span>{t("chapters.toggleLabel", { count: chapters.length })}</span>
        {expanded ? <FaChevronUp size={10} /> : <FaChevronDown size={10} />}
      </DeckifyPillButton>
      {expanded && (
        <Focusable
          flow-children="column"
          style={{
            width: "100%",
            maxHeight: 200,
            overflowY: "auto",
            display: "flex",
            flexDirection: "column",
            gap: 4,
            background: "var(--deckify-surface, rgba(255,255,255,0.04))",
            borderRadius: 10,
            padding: 8,
          }}
        >
          {chapters.map((ch) => (
            <ChapterListRow
              key={ch.startMs}
              chapter={ch}
              isCurrent={activeChapter?.startMs === ch.startMs}
              onSeekPlayback={onSeekPlayback}
            />
          ))}
        </Focusable>
      )}
    </div>
  );
};

export interface NowPlayingTabProps {
  status: StatusResponse | null;
  currentPositionMs: number;
  clockController?: unknown;
  handlePlayPause: () => void;
  handleNext: () => void;
  handlePrev: () => void;
  handleToggleRepeat: () => void;
  handleToggleLike: (trackId?: string) => void;
  handleSeekDelta: (seconds: number) => void;
  handleVolumeDelta: (delta: number) => void;
  onSetShuffle: (state: boolean) => void;
  onSeekPlayback?: (timeMs: number) => void;
  onOpenActions?: (track: TrackItem) => void;
  playbackSpeed?: number;
  onSetPlaybackSpeed?: (speed: number) => void;
  onPlayAiDj?: () => void;
  jamSession?: JamSessionStatus | null;
  onOpenJamModal?: () => void;
  onEndJam?: () => void;
  onEnterTvMode?: () => void;
  onSwitchToDeck?: () => void;
  switchingToDeck?: boolean;
}

const TrackArtwork: FC<{
  artwork?: string | null;
  canvasUrl?: string | null;
  onCanvasError?: () => void;
  isLossless?: boolean;
}> = ({ artwork, canvasUrl, onCanvasError, isLossless }) => (
  <div style={{ position: "relative", marginBottom: 24 }}>
    {canvasUrl && canvasUrl.startsWith("https://") ? (
      <video
        data-testid="now-playing-canvas-video"
        src={canvasUrl}
        width={240}
        height={240}
        muted
        loop
        autoPlay
        playsInline
        onError={onCanvasError}
        style={{
          width: 240,
          height: 240,
          borderRadius: 14,
          objectFit: "cover",
          boxShadow: "0 16px 40px rgba(0,0,0,0.6)",
        }}
      />
    ) : artwork ? (
      <DeckifyImage
        src={artwork}
        width={240}
        height={240}
        style={{ borderRadius: 14, boxShadow: "0 16px 40px rgba(0,0,0,0.6)" }}
      />
    ) : (
      <div
        style={{
          width: 240,
          height: 240,
          borderRadius: 14,
          background: "#222",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
        }}
      >
        <FaSpotify size={70} color="var(--deckify-accent, #1DB954)" />
      </div>
    )}

    {isLossless && (
      <div
        style={{
          position: "absolute",
          top: 10,
          right: 10,
          background: "rgba(0,0,0,0.8)",
          border: "1px solid var(--deckify-accent, #1DB954)",
          color: "var(--deckify-accent, #1DB954)",
          padding: "3px 8px",
          borderRadius: 6,
          fontSize: 10,
          fontWeight: 800,
        }}
      >
        LOSSLESS FLAC
      </div>
    )}
  </div>
);

interface ProgressScrubBarProps {
  durationMs: number;
  currentPositionMs: number;
  clockController?: unknown;
  handleSeekDelta: (seconds: number) => void;
  onSeekPlayback?: (timeMs: number) => void;
  chapters?: PodcastChapter[];
}

const ProgressFillTrack: FC<{ progressPercent: number; isFocused: boolean }> = ({
  progressPercent,
  isFocused,
}) => (
  <div
    style={{
      width: `${progressPercent}%`,
      height: "100%",
      background: "var(--deckify-accent, #1DB954)",
      borderRadius: 6,
      position: "relative",
      pointerEvents: "none",
    }}
  >
    <div
      style={{
        position: "absolute",
        right: -6,
        top: isFocused ? -3 : -2,
        width: isFocused ? 18 : 16,
        height: isFocused ? 18 : 16,
        borderRadius: "50%",
        background: "#fff",
        boxShadow: isFocused
          ? "0 0 0 2px var(--deckify-accent, #1DB954), 0 2px 8px rgba(0,0,0,0.8)"
          : "0 2px 6px rgba(0,0,0,0.6)",
        transition: "width 0.1s ease, height 0.1s ease, top 0.1s ease, box-shadow 0.1s ease",
      }}
    />
  </div>
);

function computeTargetMs(el: HTMLDivElement, clientX: number, durationMs: number): number | null {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0) return null;
  const pct = Math.max(0, Math.min(1, (clientX - rect.left) / rect.width));
  return pct * durationMs;
}

interface ScrubDragContext {
  durationMs: number;
  hitTargetRef: React.MutableRefObject<HTMLDivElement | null>;
  isDraggingRef: React.MutableRefObject<boolean>;
  activePointerIdRef: React.MutableRefObject<number | null>;
  dragPositionMsRef: React.MutableRefObject<number | null>;
  suppressNextClickRef: React.MutableRefObject<boolean>;
  cleanupWindowDragRef: React.MutableRefObject<(() => void) | null>;
  setIsScrubbing: (v: boolean) => void;
  setDragPositionMs: (v: number | null) => void;
  commitSeek: (targetMs: number) => void;
}

function bindWindowScrubListeners(ctx: ScrubDragContext): void {
  if (typeof window === "undefined") return;
  ctx.cleanupWindowDragRef.current?.();
  ctx.cleanupWindowDragRef.current = null;

  const isMatch = (ev: PointerEvent) =>
    ctx.isDraggingRef.current &&
    (ctx.activePointerIdRef.current === null ||
      ev.pointerId === undefined ||
      ev.pointerId === ctx.activePointerIdRef.current);

  const resetDragState = () => {
    ctx.cleanupWindowDragRef.current?.();
    ctx.cleanupWindowDragRef.current = null;
    ctx.isDraggingRef.current = false;
    ctx.activePointerIdRef.current = null;
    ctx.dragPositionMsRef.current = null;
    ctx.setIsScrubbing(false);
    ctx.setDragPositionMs(null);
  };

  const onWindowMove = (ev: PointerEvent) => {
    if (!isMatch(ev)) return;
    ev.preventDefault?.();
    const targetMs = ctx.hitTargetRef.current
      ? computeTargetMs(ctx.hitTargetRef.current, ev.clientX, ctx.durationMs)
      : null;
    if (targetMs !== null) {
      ctx.suppressNextClickRef.current = true;
      ctx.dragPositionMsRef.current = targetMs;
      ctx.setDragPositionMs(targetMs);
    }
  };

  const onWindowUp = (ev: PointerEvent) => {
    if (!isMatch(ev)) return;
    const fallbackMs = ctx.dragPositionMsRef.current;
    const targetMs =
      (ctx.hitTargetRef.current
        ? computeTargetMs(ctx.hitTargetRef.current, ev.clientX, ctx.durationMs)
        : null) ?? fallbackMs;
    ctx.suppressNextClickRef.current = true;
    resetDragState();
    try {
      ctx.hitTargetRef.current?.releasePointerCapture?.(ev.pointerId);
    } catch {
      // Ignore when pointer capture is unsupported or already released
    }
    if (targetMs !== null) {
      ctx.commitSeek(targetMs);
    }
  };

  const onWindowCancel = (ev: PointerEvent) => {
    if (!isMatch(ev)) return;
    resetDragState();
  };

  window.addEventListener("pointermove", onWindowMove);
  window.addEventListener("pointerup", onWindowUp);
  window.addEventListener("pointercancel", onWindowCancel);
  ctx.cleanupWindowDragRef.current = () => {
    window.removeEventListener("pointermove", onWindowMove);
    window.removeEventListener("pointerup", onWindowUp);
    window.removeEventListener("pointercancel", onWindowCancel);
  };
}

function createScrubHandlers(
  ctx: ScrubDragContext,
  handleSeekDelta: (seconds: number) => void
) {
  const stepSec = getScrubStepMs(ctx.durationMs) / 1000;
  return {
    handleKeyDown: (e: React.KeyboardEvent) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      e.preventDefault?.();
      e.stopPropagation?.();
      ctx.setIsScrubbing(true);
      handleSeekDelta(e.key === "ArrowLeft" ? -stepSec : stepSec);
    },
    handleGamepadDirection: (e: GamepadEvent): boolean => {
      const btn = e.detail?.button;
      if (btn !== GamepadButton.DIR_LEFT && btn !== GamepadButton.DIR_RIGHT) {
        ctx.setIsScrubbing(false);
        return false;
      }
      e.preventDefault?.();
      e.stopPropagation?.();
      ctx.setIsScrubbing(true);
      handleSeekDelta(btn === GamepadButton.DIR_LEFT ? -stepSec : stepSec);
      return true;
    },
    handlePointerDown: (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      e.preventDefault?.();
      e.stopPropagation?.();
      const targetMs = computeTargetMs(e.currentTarget, e.clientX, ctx.durationMs);
      if (targetMs === null) return;
      ctx.isDraggingRef.current = true;
      ctx.activePointerIdRef.current = e.pointerId ?? null;
      ctx.suppressNextClickRef.current = false;
      ctx.dragPositionMsRef.current = targetMs;
      ctx.setIsScrubbing(true);
      ctx.setDragPositionMs(targetMs);
      try {
        e.currentTarget.setPointerCapture?.(e.pointerId);
      } catch {
        // Ignore when pointer capture is unsupported in CEF
      }
      bindWindowScrubListeners(ctx);
    },
    handleClick: (e: React.MouseEvent<HTMLDivElement>) => {
      if (ctx.suppressNextClickRef.current) {
        ctx.suppressNextClickRef.current = false;
        return;
      }
      const targetMs = computeTargetMs(e.currentTarget, e.clientX, ctx.durationMs);
      if (targetMs !== null) {
        ctx.commitSeek(targetMs);
      }
    },
  };
}

export const ProgressScrubBar: FC<ProgressScrubBarProps> = ({ durationMs, currentPositionMs, clockController, handleSeekDelta, onSeekPlayback, chapters }) => {
  const livePositionMs = useClockPosition(
    clockController as Pick<PlaybackClockController, "positionMs" | "subscribe"> | null | undefined,
    currentPositionMs,
  );
  const [isFocused, setIsFocused] = useState(false);
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [dragPositionMs, setDragPositionMs] = useState<number | null>(null);
  const hitTargetRef = useRef<HTMLDivElement | null>(null);
  const isDraggingRef = useRef(false);
  const activePointerIdRef = useRef<number | null>(null);
  const dragPositionMsRef = useRef<number | null>(null);
  const suppressNextClickRef = useRef(false);
  const cleanupWindowDragRef = useRef<(() => void) | null>(null);

  useEffect(() => () => cleanupWindowDragRef.current?.(), []);

  const isActive = isFocused || isScrubbing;
  const effectivePositionMs = dragPositionMs ?? livePositionMs;
  const progressPercent = durationMs > 0
    ? Math.min(100, Math.max(0, (effectivePositionMs / durationMs) * 100))
    : 0;
  const commitSeek = (targetMs: number) =>
    onSeekPlayback ? onSeekPlayback(targetMs) : handleSeekDelta((targetMs - livePositionMs) / 1000);

  const { handleKeyDown, handleGamepadDirection, handlePointerDown, handleClick } = createScrubHandlers(
    { durationMs, hitTargetRef, isDraggingRef, activePointerIdRef, dragPositionMsRef, suppressNextClickRef, cleanupWindowDragRef, setIsScrubbing, setDragPositionMs, commitSeek },
    handleSeekDelta
  );

  return (
    <div style={{ width: "100%", marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.6, marginBottom: 4 }}>
        <span>{formatMs(effectivePositionMs)}</span>
        <span>{formatMs(durationMs)}</span>
      </div>

      <Focusable
        noFocusRing
        tabIndex={0}
        aria-label="Seek Playback"
        data-deckify-focused={isFocused ? "true" : undefined}
        onOKActionDescription={isScrubbing ? "Done Scrubbing" : "Scrub ←/→"}
        onActivate={() => setIsScrubbing(!isScrubbing)}
        onCancelButton={(e: GamepadEvent) => {
          if (!isScrubbing) return;
          e.preventDefault?.();
          e.stopPropagation?.();
          setIsScrubbing(false);
        }}
        onFocus={() => setIsFocused(true)}
        onBlur={() => { setIsFocused(false); setIsScrubbing(false); }}
        onGamepadFocus={() => setIsFocused(true)}
        onGamepadBlur={() => { setIsFocused(false); setIsScrubbing(false); }}
        onGamepadDirection={handleGamepadDirection}
        onKeyDown={handleKeyDown}
        style={{ width: "100%", padding: 0, overflow: "visible", borderRadius: 6, ...focusHalo(isActive) }}
      >
        <div
          ref={hitTargetRef}
          role="slider"
          aria-label="Seek"
          aria-valuemin={0}
          aria-valuemax={durationMs}
          aria-valuenow={Math.round(effectivePositionMs)}
          onPointerDown={handlePointerDown}
          onClick={handleClick}
          style={{ width: "100%", padding: "10px 0", cursor: "pointer", touchAction: "none", userSelect: "none", position: "relative" }}
        >
          <div style={{ width: "100%", height: 12, background: "rgba(255,255,255,0.15)", borderRadius: 6, overflow: "visible", pointerEvents: "none", position: "relative" }}>
            <ProgressFillTrack progressPercent={progressPercent} isFocused={isActive} />
            {chapters && chapters.length >= 2 && durationMs > 0 && chapters.map((ch) => {
              const pct = Math.min(100, Math.max(0, (ch.startMs / durationMs) * 100));
              const isPassed = effectivePositionMs >= ch.startMs;
              return (
                <div
                  key={ch.startMs}
                  data-testid="chapter-marker"
                  style={{
                    position: "absolute",
                    left: `${pct}%`,
                    top: "50%",
                    transform: "translate(-50%, -50%)",
                    width: 2,
                    height: 10,
                    borderRadius: 1,
                    background: isPassed ? "rgba(255,255,255,0.75)" : "rgba(255,255,255,0.45)",
                    pointerEvents: "none",
                  }}
                />
              );
            })}
          </div>
        </div>
      </Focusable>
    </div>
  );
};

interface TransportRowProps {
  isSpoken: boolean;
  isPlaying: boolean;
  status: StatusResponse | null;
  track?: TrackMeta | TrackItem | null;
  handlePlayPause: () => void;
  handleNext: () => void;
  handlePrev: () => void;
  handleToggleRepeat: () => void;
  handleToggleLike: (trackId?: string) => void;
  handleSeekDelta: (seconds: number) => void;
  onSetShuffle: (state: boolean) => void;
  onOpenActions?: (track: TrackItem) => void;
}

function renderPrevButton(isSpoken: boolean, handleSeekDelta: (s: number) => void, handlePrev: () => void) {
  if (!isSpoken) {
    return (
      <RoundBtn onClick={handlePrev} size={46} aria-label="Previous">
        <FaStepBackward size={18} />
      </RoundBtn>
    );
  }
  return (
    <RoundBtn onClick={() => handleSeekDelta(-15)} size={46} aria-label="Rewind 15s">
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
        <FaUndo size={13} />
        <span style={{ fontSize: 9, fontWeight: 700, marginTop: 2 }}>-15s</span>
      </div>
    </RoundBtn>
  );
}

function renderNextButton(isSpoken: boolean, handleSeekDelta: (s: number) => void, handleNext: () => void) {
  if (!isSpoken) {
    return (
      <RoundBtn onClick={handleNext} size={46} aria-label="Next">
        <FaStepForward size={18} />
      </RoundBtn>
    );
  }
  return (
    <RoundBtn onClick={() => handleSeekDelta(15)} size={46} aria-label="Forward 15s">
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", lineHeight: 1 }}>
        <FaRedo size={13} />
        <span style={{ fontSize: 9, fontWeight: 700, marginTop: 2 }}>+15s</span>
      </div>
    </RoundBtn>
  );
}

function renderTransportRow({
  isSpoken, isPlaying, status, track, handlePlayPause, handleNext,
  handlePrev, handleToggleRepeat, handleToggleLike, handleSeekDelta, onSetShuffle, onOpenActions,
}: TransportRowProps) {
  const isRepeatActive = status?.repeat_state !== undefined && status?.repeat_state !== "off";
  const isLiked = Boolean(status?.is_liked);
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 14 }}
    >
      <RoundBtn onClick={() => onSetShuffle(!status?.shuffle_state)} active={status?.shuffle_state} size={42} aria-label="Shuffle">
        <FaRandom size={16} />
      </RoundBtn>
      {renderPrevButton(isSpoken, handleSeekDelta, handlePrev)}
      <RoundBtn onClick={handlePlayPause} size={54} accent aria-label={isPlaying ? "Pause" : "Play"}>
        {isPlaying ? <FaPause size={20} /> : <FaPlay size={20} style={{ marginLeft: 2 }} />}
      </RoundBtn>
      {renderNextButton(isSpoken, handleSeekDelta, handleNext)}
      <RoundBtn onClick={handleToggleRepeat} active={isRepeatActive} size={42} aria-label="Repeat">
        <FaRedo size={15} />
        {status?.repeat_state === "track" && (
          <span style={{ position: "absolute", fontSize: 8, top: 4, right: 4, fontWeight: 900 }}>1</span>
        )}
      </RoundBtn>
      <RoundBtn onClick={() => handleToggleLike()} active={isLiked} size={42} aria-label={isLiked ? "Unlike" : "Like"}>
        {isLiked ? <FaHeart size={16} /> : <FaRegHeart size={16} />}
      </RoundBtn>
      <RoundBtn onClick={() => track && onOpenActions?.(track as TrackItem)} size={42} aria-label="Add to Playlist">
        <FaPlus size={15} />
      </RoundBtn>
    </Focusable>
  );
}

function renderSpokenSpeedDropdown({
  playbackSpeed,
  disabled,
  onSelect,
}: {
  playbackSpeed: number;
  disabled: boolean;
  onSelect: (speed: number) => void;
}) {
  return (
    <div style={{ width: "100%", maxWidth: 280, marginTop: 14 }}>
      <Dropdown
        rgOptions={PLAYBACK_SPEED_OPTIONS}
        selectedOption={playbackSpeed}
        disabled={disabled}
        onChange={(opt) => {
          const parsed = Number(opt?.data);
          if (Number.isFinite(parsed) && parsed > 0) {
            onSelect(parsed);
          }
        }}
      />
      {disabled && (
        <p style={{ fontSize: 11, opacity: 0.65, margin: "6px 0 0 0" }}>
          Playback speed requires Official Spotify Client
        </p>
      )}
    </div>
  );
}

const VolumeBar: FC<{ volume: number; handleVolumeDelta: (delta: number) => void }> = ({
  volume,
  handleVolumeDelta,
}) => (
  <div style={{ marginTop: 20, width: "100%", maxWidth: 360, display: "flex", alignItems: "center", gap: 10 }}>
    <RoundBtn onClick={() => handleVolumeDelta(-5)} size={32} aria-label="Volume Down">
      <FaVolumeMute size={12} />
    </RoundBtn>
    <InteractiveRow
      onClick={() => {}}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") handleVolumeDelta(-5);
        if (e.key === "ArrowRight") handleVolumeDelta(5);
      }}
      style={{ flex: 1, height: 10, background: "rgba(255,255,255,0.15)", borderRadius: 5, padding: 0, overflow: "hidden" }}
    >
      <div style={{ width: `${volume}%`, height: "100%", background: "var(--deckify-accent, #1DB954)" }} />
    </InteractiveRow>
    <RoundBtn onClick={() => handleVolumeDelta(5)} size={32} aria-label="Volume Up">
      <FaVolumeUp size={12} />
    </RoundBtn>
  </div>
);

function resolveIsLossless(status: StatusResponse | null): boolean {
  const legacyStream = (status as { stream_info?: { is_lossless_rate?: boolean } } | null)?.stream_info;
  return Boolean((legacyStream || status?.audio_stream_info)?.is_lossless_rate);
}

function renderDjInterludeProgressBar(currentPositionMs: number) {
  const fillPct = Math.min(100, Math.max(8, (currentPositionMs / 25000) * 100));
  return (
    <div data-testid="dj-interlude-progress-bar" style={{ width: "100%", marginBottom: 16 }}>
      <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.6, marginBottom: 4 }}>
        <span>{formatMs(currentPositionMs)}</span>
        <span>DJ X</span>
      </div>
      <div
        style={{
          width: "100%",
          height: 4,
          borderRadius: 2,
          background: "rgba(255, 255, 255, 0.2)",
          overflow: "hidden",
        }}
      >
        <div
          style={{
            width: `${fillPct}%`,
            height: "100%",
            background: "var(--deckify-accent, #1DB954)",
            borderRadius: 2,
            transition: "width 0.25s linear",
          }}
        />
      </div>
    </div>
  );
}

function renderAiDjIndicator(aiDjActive: boolean, aiDjSpeaking: boolean) {
  if (!aiDjActive && !aiDjSpeaking) return null;
  const label = aiDjSpeaking ? "AI DJ Speaking..." : "AI DJ Active";
  return (
    <div
      data-testid="ai-dj-indicator"
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 6,
        padding: "3px 10px",
        borderRadius: 999,
        marginBottom: 8,
        fontSize: 11,
        fontWeight: 700,
        letterSpacing: 0.3,
        color: aiDjSpeaking ? "var(--deckify-accent, #1DB954)" : "#fff",
        border: `1px solid ${aiDjSpeaking ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.28)"}`,
        background: aiDjSpeaking ? "rgba(29, 185, 84, 0.14)" : "rgba(255,255,255,0.08)",
      }}
    >
      {label}
    </div>
  );
}

function renderAiDjButton({
  aiDjActive,
  isSpotifyClient,
  onPlayAiDj,
}: {
  aiDjActive: boolean;
  isSpotifyClient: boolean;
  onPlayAiDj?: () => void;
}) {
  if (!onPlayAiDj || !aiDjActive) return null;
  return (
    <div style={{ marginTop: 12, display: "flex", flexDirection: "column", alignItems: "center", gap: 4 }}>
      <InteractiveRow
        data-testid="now-playing-ai-dj-btn"
        onClick={() => onPlayAiDj()}
        style={{
          width: "auto",
          minWidth: 110,
          padding: "6px 14px",
          borderRadius: 999,
          fontSize: 12,
          fontWeight: 700,
          background: aiDjActive ? "rgba(29, 185, 84, 0.2)" : "rgba(255,255,255,0.1)",
          border: `1px solid ${aiDjActive ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.2)"}`,
          color: isSpotifyClient ? "#fff" : "rgba(255,255,255,0.55)",
          opacity: isSpotifyClient ? 1 : 0.7,
        }}
      >
        {aiDjActive ? "Next DJ Vibe" : "AI DJ"}
      </InteractiveRow>
      {!isSpotifyClient && (
        <span style={{ fontSize: 11, opacity: 0.6 }}>Requires Official Spotify Client</span>
      )}
    </div>
  );
}

const JAM_PILL_STYLE = {
  width: "auto",
  minWidth: "auto",
  flexShrink: 0,
  minHeight: 36,
  padding: "6px 14px",
  borderRadius: 999,
  fontSize: 12,
  fontWeight: 700,
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
} as const;

function renderJamActionBar({
  jamSession,
  onOpenJamModal,
  onEndJam,
  onEnterTvMode,
}: {
  jamSession?: JamSessionStatus | null;
  onOpenJamModal?: () => void;
  onEndJam?: () => void;
  onEnterTvMode?: () => void;
  onSwitchToDeck?: () => void;
  switchingToDeck?: boolean;
}) {
  const isActive = Boolean(jamSession?.active);
  const guestCount = typeof jamSession?.guest_count === "number" ? jamSession.guest_count : 0;
  const activeLabel = guestCount > 0 ? `Jam Active · ${guestCount}` : "Jam Active";

  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginTop: 12, flexWrap: "wrap" }}
    >
      <DeckifyPillButton
        data-testid="now-playing-tv-mode-btn"
        onClick={() => onEnterTvMode?.()}
        style={JAM_PILL_STYLE}
      >
        <FaTv size={12} />
        <span>TV Mode</span>
      </DeckifyPillButton>
      {isActive && (
        <DeckifyPillButton
          data-testid="now-playing-jam-pill"
          onClick={() => onOpenJamModal?.()}
          style={{ ...JAM_PILL_STYLE, background: "var(--deckify-accent, #1DB954)", color: "#000000" }}
        >
          <FaQrcode size={12} />
          <span>{activeLabel}</span>
        </DeckifyPillButton>
      )}
      {isActive && jamSession?.is_host && onEndJam && (
        <DeckifyPillButton
          data-testid="now-playing-end-jam-btn"
          onClick={() => onEndJam()}
          style={{
            ...JAM_PILL_STYLE,
            background: "rgba(255, 85, 85, 0.16)",
            color: "#FF5555",
            border: "1px solid rgba(255, 85, 85, 0.4)",
          }}
        >
          End Jam
        </DeckifyPillButton>
      )}
      {!isActive && (
        <DeckifyPillButton data-testid="now-playing-start-jam-btn" onClick={() => onOpenJamModal?.()} style={JAM_PILL_STYLE}>
          <FaQrcode size={12} />
          <span>Start / Share Spotify Jam</span>
        </DeckifyPillButton>
      )}
    </Focusable>
  );
}

function resolveNowPlayingMeta(status: StatusResponse | null, playbackSpeed?: number) {
  const track = status?.track_meta || status?.track;
  return {
    track,
    artwork: track?.artwork_url || track?.image_url,
    isPlaying: Boolean(status?.is_playing),
    isLossless: resolveIsLossless(status),
    isSpoken: isSpokenContent(track),
    isSpotifyClient: status?.audio_backend === "spotify_client",
    resolvedSpeed: playbackSpeed ?? status?.playback_speed ?? 1.0,
    volume: status?.volume ?? 50,
  };
}

function ConnectBanner({
  status,
  fsmState,
  deviceScope,
  remoteDeviceName,
  onSwitchToDeck,
  switchingToDeck,
}: {
  status: StatusResponse | null;
  fsmState: ReturnType<typeof deriveFsmState>;
  deviceScope: "local" | "remote";
  remoteDeviceName: string | null;
  onSwitchToDeck?: () => void;
  switchingToDeck: boolean;
}) {
  const showSwitchBtn =
    !isDegradedFsmState(fsmState) &&
    deviceScope === "remote" &&
    Boolean(remoteDeviceName) &&
    Boolean(onSwitchToDeck);

  return (
    <Focusable
      flow-children="horizontal"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 8,
        marginBottom: 10,
        flexWrap: "wrap",
      }}
    >
      <PlaybackStatusPill
        state={fsmState}
        reason={status?.error_message ?? null}
        deviceScope={deviceScope}
        deviceName={remoteDeviceName}
        compact
      />
      {showSwitchBtn && onSwitchToDeck && (
        <DeckifyPillButton
          data-testid="now-playing-switch-to-deck-btn"
          aria-label="Switch to Deck"
          disabled={switchingToDeck}
          onClick={onSwitchToDeck}
          style={{
            minHeight: 44,
            width: "auto",
            padding: "6px 14px",
            fontSize: 12,
            fontWeight: 700,
            lineHeight: 1.5,
            border: "1px solid var(--deckify-accent, #1DB954)",
            background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
          }}
        >
          {switchingToDeck ? "Switching\u2026" : "Switch to Deck"}
        </DeckifyPillButton>
      )}
    </Focusable>
  );
}

function renderNowPlayingProgress({
  track,
  aiDjSpeaking,
  currentPositionMs,
  clockController,
  handleSeekDelta,
  onSeekPlayback,
  chapters,
}: {
  track: TrackItem | TrackMeta | null | undefined;
  aiDjSpeaking: boolean;
  currentPositionMs: number;
  clockController?: PlaybackClockController | null;
  handleSeekDelta: (seconds: number) => void;
  onSeekPlayback?: (positionMs: number) => void;
  chapters?: PodcastChapter[];
}) {
  if (track?.duration_ms && track.duration_ms > 0) {
    return (
      <ProgressScrubBar
        durationMs={track.duration_ms}
        currentPositionMs={currentPositionMs}
        clockController={clockController ?? undefined}
        handleSeekDelta={handleSeekDelta}
        onSeekPlayback={onSeekPlayback}
        chapters={chapters}
      />
    );
  }
  if (track?.media_type === "dj_interlude" || aiDjSpeaking) {
    return renderDjInterludeProgressBar(currentPositionMs);
  }
  return null;
}

function useNowPlayingViewModel(status: StatusResponse | null, playbackSpeed?: number) {
  const meta = resolveNowPlayingMeta(status, playbackSpeed);
  const aiDjActive = Boolean(status?.ai_dj_active);
  const aiDjSpeaking = Boolean(status?.ai_dj_speaking);
  const fsmState = deriveFsmState(status);
  const deviceScope = status?.device_scope ?? "local";
  const remoteDeviceName = status?.device_name ?? status?.active_device?.name ?? null;
  const showConnectBanner = isDegradedFsmState(fsmState) || (deviceScope === "remote" && Boolean(remoteDeviceName));
  return { ...meta, aiDjActive, aiDjSpeaking, fsmState, deviceScope, remoteDeviceName, showConnectBanner };
}

function readAudioFeatureSettings(status: StatusResponse | null) {
  const settingsObj = status?.settings as Record<string, unknown> | undefined;
  return {
    badgesEnabled: settingsObj?.audio_features_badges_enabled !== false,
    keyFormat: (settingsObj?.audio_features_key_format === "camelot" ? "camelot" : "standard") as
      | "standard"
      | "camelot",
    allowExternalFallback: settingsObj?.audio_features_external_fallback === true,
  };
}

function readTrackDescription(track?: TrackMeta | TrackItem | null): string {
  const raw = (track as { description?: string | null } | null | undefined)?.description;
  return typeof raw === "string" ? raw : "";
}

export const NowPlayingTab: FC<NowPlayingTabProps> = (props) => {
  const { status, currentPositionMs, clockController, playbackSpeed, switchingToDeck = false } = props;
  const { t } = useTranslation();
  const { animationsSuspended } = useAccentTheme();
  const vm = useNowPlayingViewModel(status, playbackSpeed);
  const { badgesEnabled, keyFormat, allowExternalFallback } = readAudioFeatureSettings(status);
  const trackId = extractSpotifyTrackId(vm.track);
  const audioFeature = useTrackAudioFeatures(trackId, badgesEnabled, vm.isSpoken, allowExternalFallback);

  const canvasOptIn = Boolean(status?.settings?.canvas_enabled);
  const trackUri = vm.track?.uri || (trackId ? `spotify:track:${trackId}` : "");
  const [canvasUrl, setCanvasUrl] = useState<string | null>(null);
  const [canvasFailed, setCanvasFailed] = useState<boolean>(false);

  useEffect(() => {
    setCanvasFailed(false);
    setCanvasUrl(null);
    if (!canvasOptIn || animationsSuspended || !trackUri) return;
    let cancelled = false;
    rpcClient
      .getTrackCanvas(trackUri)
      .then((res) => {
        if (cancelled) return;
        const url = res?.ok && typeof res.canvas_url === "string" ? res.canvas_url : null;
        setCanvasUrl(url && url.startsWith("https://") ? url : null);
      })
      .catch(() => {
        if (!cancelled) setCanvasUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [canvasOptIn, animationsSuspended, trackUri]);

  const activeCanvasUrl = canvasOptIn && !animationsSuspended && !canvasFailed ? canvasUrl : null;

  const trackDescription = readTrackDescription(vm.track);
  const trackDurationMs = vm.track?.duration_ms ?? 0;
  const chapters = useMemo(
    () => (vm.isSpoken ? parsePodcastChapters(trackDescription, trackDurationMs) : []),
    [vm.isSpoken, trackDescription, trackDurationMs],
  );
  const [chaptersExpanded, setChaptersExpanded] = useState(false);
  useEffect(() => {
    setChaptersExpanded(false);
  }, [trackId, vm.track?.uri]);

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        height: "100%",
        maxWidth: 500,
        margin: "0 auto",
        textAlign: "center",
      }}
    >
      <TrackArtwork
        artwork={vm.artwork}
        canvasUrl={activeCanvasUrl}
        onCanvasError={() => setCanvasFailed(true)}
        isLossless={vm.isLossless}
      />
      {renderAiDjIndicator(vm.aiDjActive, vm.aiDjSpeaking)}
      {vm.showConnectBanner && (
        <ConnectBanner
          status={status}
          fsmState={vm.fsmState}
          deviceScope={vm.deviceScope}
          remoteDeviceName={vm.remoteDeviceName}
          onSwitchToDeck={props.onSwitchToDeck}
          switchingToDeck={switchingToDeck}
        />
      )}
      <h1 style={{ fontSize: 22, fontWeight: 800, margin: "0 0 4px 0", color: "#fff" }}>
        {vm.track?.name || "Playback Idle"}
      </h1>
      <p style={{ fontSize: 15, opacity: 0.7, margin: badgesEnabled && audioFeature ? "0 0 8px 0" : "0 0 16px 0" }}>
        {vm.track?.artist || "Start playing on Spotify or pick a pinned playlist below to begin."}
      </p>
      {badgesEnabled && !vm.isSpoken && (
        <AudioFeaturesBadgesRow feature={audioFeature} keyFormat={keyFormat} />
      )}
      {renderNowPlayingProgress({
        track: vm.track,
        aiDjSpeaking: vm.aiDjSpeaking,
        currentPositionMs,
        clockController: clockController as PlaybackClockController | null | undefined,
        handleSeekDelta: props.handleSeekDelta,
        onSeekPlayback: props.onSeekPlayback,
        chapters,
      })}
      {chapters.length >= 2 && (
        <PodcastChaptersSection
          chapters={chapters}
          positionMs={currentPositionMs}
          expanded={chaptersExpanded}
          onToggleExpanded={() => setChaptersExpanded((prev) => !prev)}
          onSeekPlayback={props.onSeekPlayback}
        />
      )}
      {renderTransportRow({
        isSpoken: vm.isSpoken, isPlaying: vm.isPlaying, status, track: vm.track,
        handlePlayPause: props.handlePlayPause, handleNext: props.handleNext,
        handlePrev: props.handlePrev, handleToggleRepeat: props.handleToggleRepeat,
        handleToggleLike: props.handleToggleLike, handleSeekDelta: props.handleSeekDelta,
        onSetShuffle: props.onSetShuffle, onOpenActions: props.onOpenActions,
      })}
      {renderAiDjButton({ aiDjActive: vm.aiDjActive, isSpotifyClient: vm.isSpotifyClient, onPlayAiDj: props.onPlayAiDj })}
      {renderJamActionBar({
        jamSession: props.jamSession,
        onOpenJamModal: props.onOpenJamModal,
        onEndJam: props.onEndJam,
        onEnterTvMode: props.onEnterTvMode,
      })}
      <Focusable
        flow-children="horizontal"
        style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, marginBottom: 8 }}
      >
        <DeckifyPillButton
          data-testid="now-playing-pocket-mode-btn"
          onClick={() => {
            void Promise.resolve(rpcClient.enterPocketMode(false)).catch(() => {});
            if (typeof window !== "undefined") {
              window.dispatchEvent(new CustomEvent("deckify:pocket_mode_toggle"));
            }
          }}
          style={{ minHeight: 34, padding: "6px 14px", fontSize: 12, fontWeight: 600 }}
        >
          <FaMoon size={12} />
          <span>{t("pocketMode.enterLabel")}</span>
        </DeckifyPillButton>
      </Focusable>
      {vm.isSpoken && renderSpokenSpeedDropdown({
        playbackSpeed: vm.resolvedSpeed,
        disabled: !vm.isSpotifyClient,
        onSelect: (speed) => props.onSetPlaybackSpeed?.(speed),
      })}
      <VolumeBar volume={vm.volume} handleVolumeDelta={props.handleVolumeDelta} />
    </div>
  );
};
