import { FC, useEffect, useState } from "react";
import { Dropdown, Focusable, GamepadButton, GamepadEvent } from "@decky/ui";
import { FaRandom, FaStepBackward, FaPlay, FaPause, FaStepForward, FaRedo, FaUndo, FaHeart, FaRegHeart, FaVolumeMute, FaVolumeUp, FaPlus, FaQrcode, FaTv, FaListUl, FaChevronDown, FaChevronUp } from "react-icons/fa";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { JamSessionStatus, StatusResponse, TrackItem, TrackMeta } from "../../contracts/types";
import { DeckifyPillButton, InteractiveRow, RoundBtn, focusHalo, formatMs } from "../../shared/components/InteractiveRow";
import { PlaybackStatusPill, isDegradedFsmState } from "../../shared/components/PlaybackStatusPill";
import { deriveFsmState } from "../../shared/hooks/usePlaybackStatus";
import { type PlaybackClockController, useClockPosition } from "../../shared/hooks/usePlaybackClock";
import { PLAYBACK_SPEED_OPTIONS } from "../../shared/utils/playback";

import { AudioFeatureEntry, PodcastChapter, ProgressScrubBar, TransportRowProps } from "./NowPlayingTab";
import {
  getActiveChapterIndex,
  getSmartNextChapterTarget,
  getSmartPrevChapterTarget,
} from "./podcastChapters";

export { parsePodcastChapters } from "./podcastChapters";

export function extractSpotifyTrackId(track?: TrackMeta | TrackItem | null): string | null {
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

export function useTrackAudioFeatures(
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

export const AudioFeaturesBadgesRow: FC<{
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
  chapter: PodcastChapter & { durationMs?: number };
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
    {typeof chapter.durationMs === "number" && chapter.durationMs > 0 && (
      <span
        data-testid="chapter-duration"
        style={{
          fontSize: 11,
          fontVariantNumeric: "tabular-nums",
          color: "var(--deckify-text-muted, #B8BCBF)",
          flexShrink: 0,
        }}
      >
        {formatMs(chapter.durationMs)}
      </span>
    )}
  </InteractiveRow>
);

const ChapterControlsRow: FC<{
  chaptersCount: number;
  expanded: boolean;
  prevTarget: number | null;
  nextTarget: number | null;
  onToggleExpanded: () => void;
  onSeekPlayback?: (timeMs: number) => void;
}> = ({ chaptersCount, expanded, prevTarget, nextTarget, onToggleExpanded, onSeekPlayback }) => {
  const { t } = useTranslation();
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, flexWrap: "wrap" }}
    >
      <DeckifyPillButton
        data-testid="chapter-prev-btn"
        aria-label="Previous chapter"
        disabled={prevTarget === null}
        onClick={() => prevTarget !== null && onSeekPlayback?.(prevTarget)}
        style={{ minHeight: 36, width: "auto", padding: "6px 10px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
      >
        <FaStepBackward size={10} />
        <span>Prev</span>
      </DeckifyPillButton>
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
        <span>{t("chapters.toggleLabel", { count: chaptersCount })}</span>
        {expanded ? <FaChevronUp size={10} /> : <FaChevronDown size={10} />}
      </DeckifyPillButton>
      <DeckifyPillButton
        data-testid="chapter-next-btn"
        aria-label="Next chapter"
        disabled={nextTarget === null}
        onClick={() => nextTarget !== null && onSeekPlayback?.(nextTarget)}
        style={{ minHeight: 36, width: "auto", padding: "6px 10px", fontSize: 12, display: "inline-flex", alignItems: "center", gap: 4 }}
      >
        <span>Next</span>
        <FaStepForward size={10} />
      </DeckifyPillButton>
    </Focusable>
  );
};

export const PodcastChaptersSection: FC<{
  chapters: Array<PodcastChapter & { durationMs?: number }>;
  positionMs: number;
  clockController?: PlaybackClockController | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  onSeekPlayback?: (timeMs: number) => void;
}> = ({ chapters, positionMs, clockController, expanded, onToggleExpanded, onSeekPlayback }) => {
  const { t } = useTranslation();
  const livePositionMs = useClockPosition(clockController, positionMs);
  if (chapters.length < 2) return null;
  const activeIndex = getActiveChapterIndex(chapters, livePositionMs);
  const activeChapter = activeIndex >= 0 ? chapters[activeIndex] : null;
  const prevTarget = getSmartPrevChapterTarget(chapters, livePositionMs);
  const nextTarget = getSmartNextChapterTarget(chapters, livePositionMs);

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
      <ChapterControlsRow
        chaptersCount={chapters.length}
        expanded={expanded}
        prevTarget={prevTarget}
        nextTarget={nextTarget}
        onToggleExpanded={onToggleExpanded}
        onSeekPlayback={onSeekPlayback}
      />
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

export function renderTransportRow({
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

export function renderSpokenSpeedDropdown({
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

export const VolumeBar: FC<{ volume: number; handleVolumeDelta: (delta: number) => void }> = ({
  volume,
  handleVolumeDelta,
}) => {
  const [focused, setFocused] = useState(false);
  return (
    <div style={{ marginTop: 20, width: "100%", maxWidth: 360, display: "flex", alignItems: "center", gap: 10 }}>
      <RoundBtn onClick={() => handleVolumeDelta(-5)} size={32} aria-label="Volume Down">
        <FaVolumeMute size={12} />
      </RoundBtn>
      <Focusable
        role="slider"
        aria-label="Volume"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={volume}
        data-deckify-focused={focused ? "true" : undefined}
        onGamepadFocus={() => setFocused(true)}
        onGamepadBlur={() => setFocused(false)}
        {...({ onFocus: () => setFocused(true), onBlur: () => setFocused(false) } as Record<string, unknown>)}
        onClick={(e) => {
          const rect = (e.currentTarget as HTMLElement | null)?.getBoundingClientRect?.();
          if (!rect || rect.width <= 0) return;
          const pct = Math.min(100, Math.max(0, Math.round(((e.clientX - rect.left) / rect.width) * 100)));
          handleVolumeDelta(pct - volume);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowLeft") handleVolumeDelta(-5);
          if (e.key === "ArrowRight") handleVolumeDelta(5);
        }}
        onGamepadDirection={(e: GamepadEvent): boolean => {
          const btn = e.detail?.button;
          if (btn === GamepadButton.DIR_LEFT) {
            e.preventDefault?.();
            e.stopPropagation?.();
            handleVolumeDelta(-5);
            return true;
          }
          if (btn === GamepadButton.DIR_RIGHT) {
            e.preventDefault?.();
            e.stopPropagation?.();
            handleVolumeDelta(5);
            return true;
          }
          return false;
        }}
        style={{ flex: 1, height: 10, background: "rgba(255,255,255,0.15)", borderRadius: 5, padding: 0, overflow: "hidden", cursor: "pointer", ...focusHalo(focused) }}
      >
        <div style={{ width: `${volume}%`, height: "100%", background: "var(--deckify-accent, #1DB954)" }} />
      </Focusable>
      <RoundBtn onClick={() => handleVolumeDelta(5)} size={32} aria-label="Volume Up">
        <FaVolumeUp size={12} />
      </RoundBtn>
    </div>
  );
};

export function resolveIsLossless(status: StatusResponse | null): boolean {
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

export function renderAiDjIndicator(aiDjActive: boolean, aiDjSpeaking: boolean) {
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

export function renderAiDjButton({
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
          background: "rgba(29, 185, 84, 0.2)",
          border: "1px solid var(--deckify-accent, #1DB954)",
          color: isSpotifyClient ? "#fff" : "rgba(255,255,255,0.55)",
          opacity: isSpotifyClient ? 1 : 0.7,
        }}
      >
        Next DJ Vibe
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

export function renderJamActionBar({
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

export function ConnectBanner({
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

export function renderNowPlayingProgress({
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
