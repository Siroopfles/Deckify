import { FC, useEffect, useMemo, useRef, useState } from "react";
import { Focusable, GamepadButton, GamepadEvent } from "@decky/ui";
import { FaSpotify, FaMoon } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { useAccentTheme } from "../../core/themeBus";
import { JamSessionStatus, StatusResponse, TrackItem, TrackMeta } from "../../contracts/types";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { isValidCanvasUrl } from "../../shared/components/imagePipeline";
import { DeckifyPillButton, focusHalo, formatMs } from "../../shared/components/InteractiveRow";
import { isDegradedFsmState } from "../../shared/components/PlaybackStatusPill";
import { deriveFsmState } from "../../shared/hooks/usePlaybackStatus";
import { getScrubStepMs, useClockPosition, type PlaybackClockController } from "../../shared/hooks/usePlaybackClock";
import { isSpokenContent } from "../../shared/utils/playback";

import { AudioFeaturesBadgesRow, ConnectBanner, PodcastChaptersSection, VolumeBar, extractSpotifyTrackId, parsePodcastChapters, renderAiDjButton, renderAiDjIndicator, renderJamActionBar, renderNowPlayingProgress, renderSpokenSpeedDropdown, renderTransportRow, resolveIsLossless, useTrackAudioFeatures } from "./NowPlayingControlsLeaf";
import { ContextJumpChips } from "./ContextJumpChips";

export { parsePodcastChapters } from "./NowPlayingControlsLeaf";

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
  onOpenArtist?: (artistId: string, name?: string) => void;
  onOpenAlbum?: (albumId: string, name?: string) => void;
  onOpenPlaylist?: (playlistId: string, name?: string) => void;
  onOpenShow?: (showId: string, name?: string) => void;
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
  <div className="deckify-np-hero" style={{ position: "relative", justifyContent: "center", marginBottom: 8 }}>
    {canvasUrl && isValidCanvasUrl(canvasUrl) ? (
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
          borderRadius: "var(--deckify-radius-lg, 14px)",
          objectFit: "cover",
          boxShadow: "0 16px 40px rgba(0,0,0,0.6), 0 0 36px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
        }}
      />
    ) : artwork ? (
      <DeckifyImage
        src={artwork}
        width={240}
        height={240}
        style={{
          borderRadius: "var(--deckify-radius-lg, 14px)",
          boxShadow: "0 16px 40px rgba(0,0,0,0.6), 0 0 36px rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
        }}
      />
    ) : (
      <div
        className="deckify-card"
        style={{
          width: 240,
          height: 240,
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
        className="deckify-badge"
        style={{
          position: "absolute",
          top: 10,
          right: 10,
          background: "rgba(14,20,27,0.88)",
          border: "1px solid var(--deckify-accent, #1DB954)",
          color: "var(--deckify-accent-text, #1DB954)",
          padding: "3px 8px",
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
  /* v8 ignore start -- SSR/non-browser guard */
  if (typeof window === "undefined") return;
  /* v8 ignore stop -- end SSR/non-browser guard */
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
    /* v8 ignore start -- invariant: defensive guard if scrub hit target unmounts mid-drag */
    const targetMs = ctx.hitTargetRef.current
    /* v8 ignore stop -- end invariant: defensive guard if scrub hit target unmounts mid-drag */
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
      /* v8 ignore start -- invariant: defensive fallback if scrub hit target unmounts on pointerup */
      (ctx.hitTargetRef.current
      /* v8 ignore stop -- end invariant: defensive fallback if scrub hit target unmounts on pointerup */
        ? computeTargetMs(ctx.hitTargetRef.current, ev.clientX, ctx.durationMs)
        : null) ?? fallbackMs;
    ctx.suppressNextClickRef.current = true;
    resetDragState();
    try {
      ctx.hitTargetRef.current?.releasePointerCapture?.(ev.pointerId);
    } catch {
      // Ignore when pointer capture is unsupported or already released
    }
    /* v8 ignore start -- invariant: targetMs is always non-null from pointerup fallback */
    if (targetMs !== null) {
    /* v8 ignore stop -- end invariant: targetMs is always non-null from pointerup fallback */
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

const ChapterMarkers: FC<{
  chapters?: Array<{ startMs: number }>;
  durationMs: number;
  effectivePositionMs: number;
}> = ({ chapters, durationMs, effectivePositionMs }) => {
  if (!chapters || chapters.length < 2 || durationMs <= 0) return null;
  return (
    <>
      {chapters.map((ch) => {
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
    </>
  );
};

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
  const livePositionMsRef = useRef(livePositionMs);
  livePositionMsRef.current = livePositionMs;

  useEffect(() => () => cleanupWindowDragRef.current?.(), []);

  const isActive = isFocused || isScrubbing;
  const effectivePositionMs = dragPositionMs ?? livePositionMs;
  const progressPercent = durationMs > 0
    ? Math.min(100, Math.max(0, (effectivePositionMs / durationMs) * 100))
    : 0;
  const commitSeek = (targetMs: number) =>
    onSeekPlayback ? onSeekPlayback(targetMs) : handleSeekDelta((targetMs - livePositionMsRef.current) / 1000);

  const { handleKeyDown, handleGamepadDirection, handlePointerDown, handleClick } = createScrubHandlers(
    { durationMs, hitTargetRef, isDraggingRef, activePointerIdRef, dragPositionMsRef, suppressNextClickRef, cleanupWindowDragRef, setIsScrubbing, setDragPositionMs, commitSeek },
    handleSeekDelta
  );

  return (
    <div style={{ width: "100%", marginBottom: 16 }}>
      <div className="deckify-flex-between deckify-muted deckify-tabular" style={{ fontSize: 11, marginBottom: 4 }}>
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
            <ChapterMarkers
              chapters={chapters}
              durationMs={durationMs}
              effectivePositionMs={effectivePositionMs}
            />
          </div>
        </div>
      </Focusable>
    </div>
  );
};

export interface TransportRowProps {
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

const PocketModeLaunchButton: FC<{ label: string }> = ({ label }) => (
  <Focusable
    flow-children="horizontal"
    className="deckify-flex-row"
    style={{ justifyContent: "center", gap: 8, marginBottom: 8 }}
  >
    <DeckifyPillButton
      data-testid="now-playing-pocket-mode-btn"
      className="deckify-pill"
      onClick={() => {
        /* v8 ignore start -- SSR/non-browser guard */
        if (typeof window !== "undefined") {
        /* v8 ignore stop -- end SSR/non-browser guard */
          window.dispatchEvent(new CustomEvent("deckify:pocket_mode_toggle"));
        }
      }}
      style={{ minHeight: 34, padding: "6px 14px" }}
    >
      <FaMoon size={12} />
      <span>{label}</span>
    </DeckifyPillButton>
  </Focusable>
);

function useTrackCanvasUrl(canvasOptIn: boolean, animationsSuspended: boolean, trackUri: string) {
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
        setCanvasUrl(url && isValidCanvasUrl(url) ? url : null);
      })
      .catch(() => {
        if (!cancelled) setCanvasUrl(null);
      });
    return () => {
      cancelled = true;
    };
  }, [canvasOptIn, animationsSuspended, trackUri]);

  return {
    activeCanvasUrl: canvasOptIn && !animationsSuspended && !canvasFailed ? canvasUrl : null,
    onCanvasError: () => setCanvasFailed(true),
  };
}

const NowPlayingTitleBlock: FC<{
  name?: string | null;
  artist?: string | null;
  hasBadge: boolean;
}> = ({ name, artist, hasBadge }) => (
  <>
    <h1 style={{ fontSize: 22, fontWeight: 800, margin: "0 0 4px 0", color: "#fff" }}>
      {name || "Playback Idle"}
    </h1>
    <p style={{ fontSize: 15, opacity: 0.7, margin: hasBadge ? "0 0 8px 0" : "0 0 16px 0" }}>
      {artist || "Start playing on Spotify or pick a pinned playlist below to begin."}
    </p>
  </>
);

function useSpokenChapters(track: TrackMeta | TrackItem | null | undefined, isSpoken: boolean, trackId: string | null) {
  const trackDescription = readTrackDescription(track);
  const trackDurationMs = track?.duration_ms ?? 0;
  const chapters = useMemo(
    () => (isSpoken ? parsePodcastChapters(trackDescription, trackDurationMs) : []),
    [isSpoken, trackDescription, trackDurationMs],
  );
  const [chaptersExpanded, setChaptersExpanded] = useState(false);
  useEffect(() => {
    setChaptersExpanded(false);
  }, [trackId, track?.uri]);
  return { chapters, chaptersExpanded, toggleChaptersExpanded: () => setChaptersExpanded((prev) => !prev) };
}

export const NowPlayingTab: FC<NowPlayingTabProps> = (props) => {
  const { status, currentPositionMs, clockController, playbackSpeed, switchingToDeck = false } = props;
  const { t } = useTranslation();
  const { animationsSuspended } = useAccentTheme();
  const vm = useNowPlayingViewModel(status, playbackSpeed);
  const { badgesEnabled, keyFormat, allowExternalFallback } = readAudioFeatureSettings(status);
  const trackId = extractSpotifyTrackId(vm.track);
  const audioFeature = useTrackAudioFeatures(trackId, badgesEnabled, vm.isSpoken, allowExternalFallback);
  const trackUri = vm.track?.uri || (trackId ? `spotify:track:${trackId}` : "");
  const { activeCanvasUrl, onCanvasError } = useTrackCanvasUrl(Boolean(status?.settings?.canvas_enabled), animationsSuspended, trackUri);
  const { chapters, chaptersExpanded, toggleChaptersExpanded } = useSpokenChapters(vm.track, vm.isSpoken, trackId);

  return (
    <div
      className="deckify-np"
      style={{ alignItems: "center", justifyContent: "center", height: "100%", maxWidth: 500, margin: "0 auto", textAlign: "center" }}
    >
      <TrackArtwork artwork={vm.artwork} canvasUrl={activeCanvasUrl} onCanvasError={onCanvasError} isLossless={vm.isLossless} />
      {renderAiDjIndicator(vm.aiDjActive, vm.aiDjSpeaking)}
      {vm.showConnectBanner && (
        <ConnectBanner
          status={status} fsmState={vm.fsmState} deviceScope={vm.deviceScope}
          remoteDeviceName={vm.remoteDeviceName} onSwitchToDeck={props.onSwitchToDeck} switchingToDeck={switchingToDeck}
        />
      )}
      <NowPlayingTitleBlock name={vm.track?.name} artist={vm.track?.artist} hasBadge={Boolean(badgesEnabled && audioFeature)} />
      <ContextJumpChips
        status={status}
        track={vm.track}
        onOpenArtist={props.onOpenArtist}
        onOpenAlbum={props.onOpenAlbum}
        onOpenPlaylist={props.onOpenPlaylist}
        onOpenShow={props.onOpenShow}
      />
      {badgesEnabled && !vm.isSpoken && <AudioFeaturesBadgesRow feature={audioFeature} keyFormat={keyFormat} />}
      {renderNowPlayingProgress({
        track: vm.track, aiDjSpeaking: vm.aiDjSpeaking, currentPositionMs,
        clockController: clockController as PlaybackClockController | null | undefined,
        handleSeekDelta: props.handleSeekDelta, onSeekPlayback: props.onSeekPlayback, chapters,
      })}
      {chapters.length >= 2 && (
        <PodcastChaptersSection
          chapters={chapters} positionMs={currentPositionMs}
          clockController={clockController as PlaybackClockController | null | undefined}
          expanded={chaptersExpanded} onToggleExpanded={toggleChaptersExpanded}
          onSeekPlayback={props.onSeekPlayback}
        />
      )}
      {renderTransportRow({
        isSpoken: vm.isSpoken, isPlaying: vm.isPlaying, status, track: vm.track,
        handlePlayPause: props.handlePlayPause, handleNext: props.handleNext, handlePrev: props.handlePrev,
        handleToggleRepeat: props.handleToggleRepeat, handleToggleLike: props.handleToggleLike,
        handleSeekDelta: props.handleSeekDelta, onSetShuffle: props.onSetShuffle, onOpenActions: props.onOpenActions,
      })}
      {renderAiDjButton({ aiDjActive: vm.aiDjActive, isSpotifyClient: vm.isSpotifyClient, onPlayAiDj: props.onPlayAiDj })}
      {renderJamActionBar({ jamSession: props.jamSession, onOpenJamModal: props.onOpenJamModal, onEndJam: props.onEndJam, onEnterTvMode: props.onEnterTvMode })}
      <PocketModeLaunchButton label={t("pocketMode.enterLabel")} />
      {vm.isSpoken && renderSpokenSpeedDropdown({ playbackSpeed: vm.resolvedSpeed, disabled: !vm.isSpotifyClient, onSelect: (speed) => props.onSetPlaybackSpeed?.(speed) })}
      <VolumeBar volume={vm.volume} handleVolumeDelta={props.handleVolumeDelta} />
    </div>
  );
};
