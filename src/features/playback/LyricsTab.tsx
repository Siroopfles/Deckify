import { FC, RefObject, useEffect, useMemo, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { FaLanguage, FaMicrophone, FaMinus, FaPlus, FaSyncAlt, FaUndo } from "react-icons/fa";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { FeatureStatus, SyncedLine, isFeatureActive } from "../../contracts/types";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { SkeletonLyrics } from "../../shared/components/SkeletonLoader";
import { useClockPosition, type PlaybackClockController } from "../../shared/hooks/usePlaybackClock";

import {
  type KlyricLine,
  type KlyricWord,
  type TlyricLine,
  buildLyricLineKey,
  matchTlyricLine,
  parseKlyric,
  parseTlyric,
  readKlyricWords,
  readTranslationText,
} from "./lyricsParsing";

export {
  type KlyricLine,
  type KlyricWord,
  type TlyricLine,
  buildLyricLineKey,
  matchTlyricLine,
  parseKlyric,
  parseTlyric,
};

function renderKaraokeWords(
  words: KlyricWord[],
  effectivePosMs: number,
  animationsSuspended = false,
) {
  if (animationsSuspended) {
    return (
      <span>
        {words.map((word, idx) => (
          <span
            key={`${word.start_ms}-${word.text}-${idx}`}
            data-testid="klyric-word"
            style={{ color: "var(--deckify-accent, #1DB954)" }}
          >
            {word.text}
          </span>
        ))}
      </span>
    );
  }
  return (
    <span>
      {words.map((word, idx) => {
        const endMs = word.start_ms + Math.max(0, word.duration_ms);
        const isDone = effectivePosMs >= endMs;
        const isActive = effectivePosMs >= word.start_ms && effectivePosMs < endMs;
        if (isDone) {
          return (
            <span key={`${word.start_ms}-${word.text}-${idx}`} data-testid="klyric-word" style={{ color: "var(--deckify-accent, #1DB954)" }}>
              {word.text}
            </span>
          );
        }
        if (isActive && word.duration_ms > 0) {
          const pct = Math.min(100, Math.max(0, ((effectivePosMs - word.start_ms) / word.duration_ms) * 100));
          return (
            <span
              key={`${word.start_ms}-${word.text}-${idx}`}
              data-testid="klyric-word"
              style={{
                color: "var(--deckify-accent, #1DB954)",
                backgroundImage: `linear-gradient(to right, var(--deckify-accent, #1DB954) ${pct}%, var(--deckify-text, #FFFFFF) ${pct}%)`,
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
              }}
            >
              {word.text}
            </span>
          );
        }
        return (
          <span key={`${word.start_ms}-${word.text}-${idx}`} data-testid="klyric-word" style={{ color: "var(--deckify-text, #FFFFFF)", opacity: 0.7 }}>
            {word.text}
          </span>
        );
      })}
    </span>
  );
}

export const LYRICS_SOURCES = [
  { offset: 0, label: "Spotify" },
  { offset: 1, label: "LRCLIB" },
  { offset: 2, label: "NetEase" },
  { offset: 3, label: "Musixmatch" },
  { offset: 4, label: "Lyrics.ovh" },
] as const;

export interface LyricsTabProps {
  trackName?: string;
  clockController?: unknown;
  artistName?: string;
  lyricsSource?: string;
  lyricsCached?: boolean;
  handleNextLyricsSource: () => void;
  onSelectLyricsSource?: (offset: number, label: string) => void;
  loadingLyrics: boolean;
  syncedLyrics: SyncedLine[];
  plainLyrics?: string | null;
  plainRomanizedLines?: (string | null)[] | null;
  klyricRaw?: string | null;
  tlyricRaw?: string | null;
  ecoActive?: boolean;
  currentLineIndex: number;
  activeLineRef?: RefObject<HTMLDivElement | null>;
  onSeekPlayback: (timeMs: number) => void;
  trackOffsetMs?: number;
  sinkLatencyOffsetMs?: number;
  onNudgeOffset?: (deltaMs: number) => void;
  onResetOffset?: () => void;
  romanizeEnabled?: boolean;
  romanizeDisplayStyle?: "dual" | "romanized_only";
  onToggleRomanize?: () => void;
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
  onToggleKaraoke?: () => void;
  onToggleTranslation?: () => void;
  travelModeEnabled?: boolean;
  featureStatuses?: FeatureStatus[];
}

function formatOffsetBadge(offsetMs: number): string {
  const secs = offsetMs / 1000;
  if (offsetMs > 0) return `+${secs.toFixed(1)}s`;
  if (offsetMs < 0) return `${secs.toFixed(1)}s`;
  return "0.0s";
}

interface LyricsNudgeToolbarProps {
  trackOffsetMs: number;
  onNudgeOffset?: (deltaMs: number) => void;
  onResetOffset?: () => void;
  romanizeEnabled: boolean;
  showRomanizeToggle?: boolean;
  onToggleRomanize?: () => void;
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
  onToggleKaraoke?: () => void;
  onToggleTranslation?: () => void;
}

const COMPACT_TOGGLE_BASE = {
  minHeight: 36,
  padding: "8px 12px",
  fontSize: 12,
  fontWeight: 600,
  borderRadius: 12,
} as const;

function getLyricsToggleStyle(active: boolean, withBorder = true) {
  return {
    ...COMPACT_TOGGLE_BASE,
    fontWeight: withBorder ? COMPACT_TOGGLE_BASE.fontWeight : 700,
    color: active ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.85)",
    background: active ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "rgba(255,255,255,0.08)",
    ...(withBorder
      ? { border: active ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid transparent" }
      : {}),
  };
}

const LyricsOffsetControls: FC<{
  trackOffsetMs: number;
  onNudgeOffset?: (deltaMs: number) => void;
  onResetOffset?: () => void;
}> = ({ trackOffsetMs, onNudgeOffset, onResetOffset }) => {
  const hasOffset = trackOffsetMs !== 0;
  return (
    <>
      <InteractiveRow
        onClick={() => onNudgeOffset?.(-500)}
        style={{ ...COMPACT_TOGGLE_BASE, fontWeight: 700, background: "rgba(255,255,255,0.08)" }}
      >
        <FaMinus size={10} style={{ marginRight: 4 }} />
        -0.5s
      </InteractiveRow>
      <span
        style={{
          fontSize: 12,
          fontWeight: 700,
          padding: "4px 8px",
          borderRadius: 8,
          color: hasOffset ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.6)",
          background: hasOffset ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18)" : "rgba(255,255,255,0.06)",
        }}
      >
        {formatOffsetBadge(trackOffsetMs)}
      </span>
      <InteractiveRow
        onClick={() => onNudgeOffset?.(500)}
        style={{ ...COMPACT_TOGGLE_BASE, fontWeight: 700, background: "rgba(255,255,255,0.08)" }}
      >
        <FaPlus size={10} style={{ marginRight: 4 }} />
        +0.5s
      </InteractiveRow>
      <InteractiveRow
        onClick={() => onResetOffset?.()}
        style={{ ...COMPACT_TOGGLE_BASE, fontWeight: 700, background: "rgba(255,255,255,0.08)", opacity: hasOffset ? 1 : 0.4 }}
      >
        <FaUndo size={10} style={{ marginRight: 4 }} />
        Reset
      </InteractiveRow>
    </>
  );
};

export const LyricsNudgeToolbar: FC<LyricsNudgeToolbarProps> = ({
  trackOffsetMs,
  onNudgeOffset,
  onResetOffset,
  romanizeEnabled,
  showRomanizeToggle = true,
  onToggleRomanize,
  karaokeEnabled = true,
  translationEnabled = false,
  onToggleKaraoke,
  onToggleTranslation,
}) => {
  const { t } = useTranslation();
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}
    >
      <LyricsOffsetControls
        trackOffsetMs={trackOffsetMs}
        onNudgeOffset={onNudgeOffset}
        onResetOffset={onResetOffset}
      />
      {showRomanizeToggle && (
        <InteractiveRow
          active={romanizeEnabled}
          onClick={() => onToggleRomanize?.()}
          style={getLyricsToggleStyle(romanizeEnabled, false)}
        >
          <FaLanguage size={12} style={{ marginRight: 4 }} />
          Romanize
        </InteractiveRow>
      )}
      <InteractiveRow
        data-testid="lyrics-karaoke-toggle"
        active={karaokeEnabled}
        onClick={() => onToggleKaraoke?.()}
        style={getLyricsToggleStyle(karaokeEnabled)}
      >
        <FaMicrophone size={11} style={{ marginRight: 4 }} />
        {t("lyrics.karaokeToggle")}
      </InteractiveRow>
      <InteractiveRow
        data-testid="lyrics-translation-toggle"
        active={translationEnabled}
        onClick={() => onToggleTranslation?.()}
        style={getLyricsToggleStyle(translationEnabled)}
      >
        <FaLanguage size={12} style={{ marginRight: 4 }} />
        {t("lyrics.translationToggle")}
      </InteractiveRow>
      <span style={{ marginLeft: "auto", fontSize: 12, opacity: 0.55 }}>
        X -0.5s · Y +0.5s
      </span>
    </Focusable>
  );
};

function renderTranslationLine(translation: string, isCurrent?: boolean) {
  return (
    <span
      data-testid="tlyric-line"
      style={{
        fontSize: 12,
        fontWeight: 400,
        lineHeight: 1.4,
        color: "var(--deckify-text-muted, #B8BCBF)",
        opacity: isCurrent ? 0.95 : 0.65,
      }}
    >
      {translation}
    </span>
  );
}

interface LyricLineContentOptions {
  romanizeEnabled?: boolean;
  displayStyle?: "dual" | "romanized_only";
  isCurrent?: boolean;
  karaokeEnabled?: boolean;
  words?: KlyricWord[];
  effectivePosMs?: number;
  animationsSuspended?: boolean;
  translationEnabled?: boolean;
  translation?: string | null;
}

function getLyricPrimaryNode(text: string, opts: LyricLineContentOptions) {
  if (opts.isCurrent && opts.karaokeEnabled && opts.words?.length) {
    /* v8 ignore start -- defensive default when effectivePosMs is omitted */
    return renderKaraokeWords(opts.words, opts.effectivePosMs ?? 0, Boolean(opts.animationsSuspended));
    /* v8 ignore stop -- end defensive default when effectivePosMs is omitted */
  }
  return text;
}

function renderLyricLineContent(
  text: string,
  romanized: string | null | undefined,
  options?: LyricLineContentOptions,
) {
  /* v8 ignore start -- defensive default when options object is omitted */
  const opts = options ?? {};
  /* v8 ignore stop -- end defensive default when options object is omitted */
  const primaryNode = getLyricPrimaryNode(text, opts);
  const showRomanized = Boolean(opts.romanizeEnabled && romanized);
  const showTranslation = Boolean(opts.translationEnabled && opts.translation);
  const romanOnly = showRomanized && opts.displayStyle === "romanized_only";

  if (!showRomanized && !showTranslation) return primaryNode;
  if (romanOnly && !showTranslation) return romanized;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span>{romanOnly ? romanized : primaryNode}</span>
      {showRomanized && !romanOnly && (
        <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.72, lineHeight: 1.3 }}>
          {romanized}
        </span>
      )}
      {showTranslation && renderTranslationLine(opts.translation!, opts.isCurrent)}
    </div>
  );
}

interface PlainLyricsBodyProps {
  plainLyrics?: string | null;
  plainRomanizedLines?: (string | null)[] | null;
  romanizeEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
}

const PlainLyricsBody: FC<PlainLyricsBodyProps> = ({
  plainLyrics,
  plainRomanizedLines,
  romanizeEnabled,
  romanizeDisplayStyle,
}) => {
  if (!plainLyrics) {
    return (
      <div style={{ padding: "24px 0" }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, margin: "0 0 8px 0" }}>No Lyrics Available</h3>
        <p style={{ fontSize: 14, opacity: 0.6, margin: 0, lineHeight: 1.5 }}>
          No synced or plain lyrics were found for this track. Press Try Next Source to search another provider.
        </p>
      </div>
    );
  }
  if (romanizeEnabled && plainRomanizedLines && plainRomanizedLines.length > 0) {
    const lines = plainLyrics.split("\n");
    return (
      <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "24px 0", fontSize: 14, lineHeight: 1.5, opacity: 0.85 }}>
        {lines.map((line, idx) => (
          <div key={idx}>
            {renderLyricLineContent(line, plainRomanizedLines[idx], {
              romanizeEnabled: true,
              displayStyle: romanizeDisplayStyle,
            })}
          </div>
        ))}
      </div>
    );
  }
  return (
    <div style={{ flex: 1, overflowY: "auto", whiteSpace: "pre-line", opacity: 0.7, fontSize: 14, lineHeight: 1.5, padding: "24px 0" }}>
      {plainLyrics}
    </div>
  );
};

interface LyricsHeaderProps {
  trackName?: string;
  artistName?: string;
  lyricsSource?: string;
  lyricsCached: boolean;
  travelModeEnabled?: boolean;
  handleNextLyricsSource: () => void;
}

function renderLyricsHeader({
  trackName,
  artistName,
  lyricsSource,
  lyricsCached,
  travelModeEnabled,
  handleNextLyricsSource,
}: LyricsHeaderProps) {
  return (
    <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", marginBottom: 12, gap: 10, flexWrap: "wrap" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0, flex: 1 }}>
        <FaMicrophone size={18} color="var(--deckify-accent, #1DB954)" style={{ flexShrink: 0 }} />
        <div style={{ minWidth: 0, overflow: "hidden" }}>
          <h2 style={{ fontSize: 20, fontWeight: 700, margin: 0 }}>Lyrics</h2>
          <span style={{ fontSize: 12, opacity: 0.6, display: "block", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {trackName} — {artistName}
          </span>
        </div>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        {travelModeEnabled && (
          <span
            data-testid="lyrics-offline-pill"
            style={{
              fontSize: 12,
              background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
              color: "var(--deckify-accent, #1DB954)",
              padding: "4px 8px",
              borderRadius: 12,
              fontWeight: 700,
            }}
          >
            Offline Mode · Cached .lrc
          </span>
        )}
        <span style={{ fontSize: 12, background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)", color: "var(--deckify-accent, #1DB954)", padding: "4px 8px", borderRadius: 12, fontWeight: 700 }}>
          Source: {lyricsSource || "Auto"}{lyricsCached ? " (Cached)" : ""}
        </span>
        <InteractiveRow
          onClick={handleNextLyricsSource}
          style={{ minHeight: 36, padding: "8px 12px", fontSize: 12, fontWeight: 700, background: "rgba(255,255,255,0.08)", borderRadius: 12 }}
        >
          <FaSyncAlt size={10} style={{ marginRight: 4 }} />
          Try Next Source
        </InteractiveRow>
      </div>
    </div>
  );
}

interface SyncedLyricsListProps {
  syncedLyrics: SyncedLine[];
  klyricRaw?: string | null;
  tlyricRaw?: string | null;
  ecoActive?: boolean;
  currentLineIndex: number;
  clockController?: unknown;
  activeLineRef?: RefObject<HTMLDivElement | null>;
  onSeekPlayback: (timeMs: number) => void;
  trackOffsetMs: number;
  sinkLatencyOffsetMs?: number;
  romanizeEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
}

function resolveLineKaraokeAndTranslation(params: {
  line: SyncedLine;
  isCurrent: boolean;
  karaokeEnabled: boolean;
  translationEnabled: boolean;
  parsedKlyricLines: KlyricLine[];
  parsedTlyricLines: TlyricLine[];
}) {
  const { line, isCurrent, karaokeEnabled, translationEnabled, parsedKlyricLines, parsedTlyricLines } = params;
  let words: KlyricWord[] | undefined;
  if (isCurrent && karaokeEnabled) {
    const inlineWords = readKlyricWords(line);
    words = inlineWords.length > 0
      ? inlineWords
      : parsedKlyricLines.find((k) => Math.abs(k.timeMs - line.time_ms) <= 1500)?.words;
  }
  const inlineTranslation = translationEnabled ? readTranslationText(line) : null;
  const translation = translationEnabled
    ? (inlineTranslation ?? (parsedTlyricLines.length > 0 ? matchTlyricLine(parsedTlyricLines, line.time_ms) : null))
    : null;
  return { words, translation };
}

function computeActiveLyricLineIndex(
  syncedLyrics: SyncedLine[],
  currentLineIndex: number,
  clockController: unknown,
  effectivePosMs: number,
): number {
  if (!clockController || syncedLyrics.length === 0) return currentLineIndex;
  let idx = -1;
  for (let i = 0; i < syncedLyrics.length; i++) {
    if (effectivePosMs >= syncedLyrics[i].time_ms) idx = i;
    else break;
  }
  return idx;
}

const SyncedLyricsList: FC<SyncedLyricsListProps> = ({
  syncedLyrics, klyricRaw, tlyricRaw, ecoActive = false, currentLineIndex,
  clockController, activeLineRef, onSeekPlayback, trackOffsetMs,
  sinkLatencyOffsetMs = 0, romanizeEnabled, romanizeDisplayStyle,
  karaokeEnabled = true, translationEnabled = false,
}) => {
  const livePositionMs = useClockPosition(
    clockController as Pick<PlaybackClockController, "positionMs" | "subscribe"> | null | undefined,
    0,
  );
  const parsedKlyricLines = useMemo(() => (klyricRaw ? parseKlyric(klyricRaw) : []), [klyricRaw]);
  const parsedTlyricLines = useMemo(() => (tlyricRaw ? parseTlyric(tlyricRaw) : []), [tlyricRaw]);
  const animationsSuspended = Boolean(ecoActive || (typeof document !== "undefined" && document.hidden));
  const clampedSinkLatency = Math.min(500, Math.max(-500, Number.isFinite(sinkLatencyOffsetMs) ? sinkLatencyOffsetMs : 0));
  const effectivePosMs = livePositionMs - trackOffsetMs - clampedSinkLatency;
  const effectiveLineIndex = computeActiveLyricLineIndex(syncedLyrics, currentLineIndex, clockController, effectivePosMs);

  const localActiveRef = useRef<HTMLDivElement | null>(null);
  const resolvedRef = activeLineRef ?? localActiveRef;

  useEffect(() => {
    const el = resolvedRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: animationsSuspended ? "auto" : "smooth", block: "center" });
    }
  }, [effectiveLineIndex, resolvedRef, animationsSuspended]);

  return (
    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "24px 0" }}>
      {syncedLyrics.map((line, idx) => {
        const isCurrent = idx === effectiveLineIndex;
        const { words, translation } = resolveLineKaraokeAndTranslation({
          line, isCurrent, karaokeEnabled, translationEnabled, parsedKlyricLines, parsedTlyricLines,
        });
        return (
          <div
            key={buildLyricLineKey(line.time_ms, line.text, idx)}
            ref={isCurrent ? resolvedRef : undefined}
            data-active={isCurrent ? "true" : "false"}
          >
            <InteractiveRow
              onClick={() => onSeekPlayback(Math.max(0, line.time_ms + trackOffsetMs + clampedSinkLatency))}
              active={isCurrent}
              style={{
                fontSize: isCurrent ? "calc(20px * var(--deckify-scale, 1))" : "calc(14px * var(--deckify-scale, 1))",
                fontWeight: isCurrent ? 700 : 400,
                color: isCurrent ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text-muted, rgba(255,255,255,0.62))",
                background: isCurrent ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.15)" : "transparent",
                padding: "8px 12px",
              }}
            >
              {renderLyricLineContent(line.text, line.romanized, {
                romanizeEnabled, displayStyle: romanizeDisplayStyle, isCurrent,
                karaokeEnabled, words, effectivePosMs, animationsSuspended,
                translationEnabled, translation,
              })}
            </InteractiveRow>
          </div>
        );
      })}
    </div>
  );
};

function renderLyricsSourcesBar(
  lyricsSource?: string,
  onSelectLyricsSource?: (offset: number, label: string) => void,
) {
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 8 }}
    >
      {LYRICS_SOURCES.map((src) => {
        const isActive = lyricsSource === src.label;
        return (
          <InteractiveRow
            key={src.offset}
            active={isActive}
            onClick={() => onSelectLyricsSource?.(src.offset, src.label)}
            style={{
              minHeight: 36,
              padding: "8px 12px",
              fontSize: 12,
              fontWeight: isActive ? 700 : 400,
              color: isActive ? "var(--deckify-accent, #1DB954)" : "rgba(255, 255, 255, 0.85)",
              background: isActive ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "rgba(255, 255, 255, 0.08)",
              borderRadius: 12,
            }}
          >
            {src.label}
          </InteractiveRow>
        );
      })}
    </Focusable>
  );
}

function runAbortableLyricsAction(
  controllerRef: { current: AbortController | null },
  action: () => unknown,
  label: string,
) {
  controllerRef.current?.abort();
  const controller = new AbortController();
  controllerRef.current = controller;
  void withAbortSignal(Promise.resolve(action()), controller.signal).catch((err) => {
    if (!controller.signal.aborted && !isAbortError(err)) {
      console.error(`[Deckify LyricsTab] ${label}:`, err);
    }
  });
}

function useLyricsToggleState(params: {
  karaokeEnabledProp?: boolean;
  translationEnabledProp?: boolean;
  onToggleKaraoke?: () => void;
  onToggleTranslation?: () => void;
}) {
  const { karaokeEnabledProp, translationEnabledProp, onToggleKaraoke, onToggleTranslation } = params;
  const [localKaraoke, setLocalKaraoke] = useState(true);
  const [localTranslation, setLocalTranslation] = useState(false);

  const effectiveKaraoke = karaokeEnabledProp ?? localKaraoke;
  const effectiveTranslation = translationEnabledProp ?? localTranslation;

  const handleToggleKaraoke = () => {
    const next = !effectiveKaraoke;
    if (onToggleKaraoke) onToggleKaraoke();
    else {
      setLocalKaraoke(next);
      void Promise.resolve(rpcClient.setSetting("lyrics_karaoke_enabled", next)).catch(() => {});
    }
  };

  const handleToggleTranslation = () => {
    const next = !effectiveTranslation;
    if (onToggleTranslation) onToggleTranslation();
    else {
      setLocalTranslation(next);
      void Promise.resolve(rpcClient.setSetting("lyrics_translation_enabled", next)).catch(() => {});
    }
  };

  return { effectiveKaraoke, effectiveTranslation, handleToggleKaraoke, handleToggleTranslation };
}

function useLyricsAbortController() {
  const controllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
      controllerRef.current = null;
    };
  }, []);
  return controllerRef;
}

export const LyricsTab: FC<LyricsTabProps> = (props) => {
  const {
    trackName, clockController, artistName, lyricsSource, lyricsCached = false,
    handleNextLyricsSource, onSelectLyricsSource, loadingLyrics, syncedLyrics,
    plainLyrics, plainRomanizedLines, klyricRaw, tlyricRaw, ecoActive = false, currentLineIndex, activeLineRef,
    onSeekPlayback, trackOffsetMs = 0, sinkLatencyOffsetMs = 0,
    onNudgeOffset, onResetOffset, romanizeEnabled = false,
    romanizeDisplayStyle = "dual", onToggleRomanize,
    karaokeEnabled: karaokeEnabledProp, translationEnabled: translationEnabledProp,
    onToggleKaraoke, onToggleTranslation, travelModeEnabled = false, featureStatuses,
  } = props;
  const toggles = useLyricsToggleState({
    karaokeEnabledProp, translationEnabledProp, onToggleKaraoke, onToggleTranslation,
  });
  const controllerRef = useLyricsAbortController();
  const safeNextLyricsSource = () =>
    runAbortableLyricsAction(controllerRef, handleNextLyricsSource, "Next lyrics source error");
  const safeSelectLyricsSource = onSelectLyricsSource
    ? (offset: number, label: string) =>
        runAbortableLyricsAction(controllerRef, () => onSelectLyricsSource(offset, label), "Select lyrics source error")
    : undefined;
  const romanizeModuleActive = isFeatureActive(featureStatuses, "romanize");
  const effectiveRomanizeEnabled = romanizeEnabled && romanizeModuleActive;
  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
      {renderLyricsHeader({ trackName, artistName, lyricsSource, lyricsCached, travelModeEnabled, handleNextLyricsSource: safeNextLyricsSource })}
      {renderLyricsSourcesBar(lyricsSource, safeSelectLyricsSource)}
      <LyricsNudgeToolbar
        trackOffsetMs={trackOffsetMs} onNudgeOffset={onNudgeOffset} onResetOffset={onResetOffset}
        romanizeEnabled={effectiveRomanizeEnabled} showRomanizeToggle={romanizeModuleActive}
        onToggleRomanize={onToggleRomanize} karaokeEnabled={toggles.effectiveKaraoke}
        translationEnabled={toggles.effectiveTranslation} onToggleKaraoke={toggles.handleToggleKaraoke}
        onToggleTranslation={toggles.handleToggleTranslation}
      />
      {loadingLyrics ? <SkeletonLyrics /> : syncedLyrics.length > 0 ? (
        <SyncedLyricsList
          syncedLyrics={syncedLyrics} klyricRaw={klyricRaw} tlyricRaw={tlyricRaw} ecoActive={ecoActive}
          currentLineIndex={currentLineIndex} clockController={clockController}
          activeLineRef={activeLineRef} onSeekPlayback={onSeekPlayback} trackOffsetMs={trackOffsetMs}
          sinkLatencyOffsetMs={sinkLatencyOffsetMs} romanizeEnabled={effectiveRomanizeEnabled}
          romanizeDisplayStyle={romanizeDisplayStyle} karaokeEnabled={toggles.effectiveKaraoke}
          translationEnabled={toggles.effectiveTranslation}
        />
      ) : (
        <PlainLyricsBody
          plainLyrics={plainLyrics} plainRomanizedLines={plainRomanizedLines}
          romanizeEnabled={effectiveRomanizeEnabled} romanizeDisplayStyle={romanizeDisplayStyle}
        />
      )}
    </div>
  );
};
