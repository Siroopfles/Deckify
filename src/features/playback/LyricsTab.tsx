import { FC, RefObject, useEffect, useRef, useState } from "react";
import { Focusable } from "@decky/ui";
import { FaLanguage, FaMicrophone, FaMinus, FaPlus, FaSyncAlt, FaUndo } from "react-icons/fa";
import { isAbortError, withAbortSignal } from "../../core/coalesce";
import { rpcClient } from "../../core/rpcClient";
import { translate } from "../../i18n";
import { FeatureStatus, SyncedLine, isFeatureActive } from "../../contracts/types";
import { InteractiveRow } from "../../shared/components/InteractiveRow";
import { SkeletonLyrics } from "../../shared/components/SkeletonLoader";
import { useClockPosition, type PlaybackClockController } from "../../shared/hooks/usePlaybackClock";

export interface KlyricWord {
  start_ms: number;
  duration_ms: number;
  text: string;
}

export interface KlyricLine {
  timeMs: number;
  durationMs: number;
  text: string;
  words: KlyricWord[];
}

export interface TlyricLine {
  timeMs: number;
  text: string;
}

const KLYRIC_LINE_RE = /^\[(\d+),(\d+)\](.*)$/;
const KLYRIC_WORD_RE = /\((\d+),(\d+)(?:,\d+)?\)([^()]*)/g;
const LRC_TIMESTAMP_RE = /^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\](.*)$/;

function parseLrcTimestampLine(line: string): { timeMs: number; text: string } | null {
  const m = LRC_TIMESTAMP_RE.exec(line.trim());
  if (!m) return null;
  const min = Number(m[1]);
  const sec = Number(m[2]);
  const fracRaw = m[3] ?? "0";
  const fracMs = fracRaw.length === 3 ? Number(fracRaw) : fracRaw.length === 2 ? Number(fracRaw) * 10 : Number(fracRaw) * 100;
  if (!Number.isFinite(min) || !Number.isFinite(sec) || !Number.isFinite(fracMs)) return null;
  return { timeMs: (min * 60 + sec) * 1000 + fracMs, text: (m[4] ?? "").trim() };
}

export function parseKlyric(raw: string): KlyricLine[] {
  if (!raw || typeof raw !== "string") return [];
  const results: KlyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;
    const km = KLYRIC_LINE_RE.exec(trimmed);
    if (km) {
      const startMs = Number(km[1]);
      const durMs = Number(km[2]);
      const body = km[3] ?? "";
      const words: KlyricWord[] = [];
      KLYRIC_WORD_RE.lastIndex = 0;
      let wm: RegExpExecArray | null;
      while ((wm = KLYRIC_WORD_RE.exec(body)) !== null) {
        words.push({ start_ms: startMs + Number(wm[1]), duration_ms: Number(wm[2]), text: wm[3] ?? "" });
      }
      const text = words.length > 0 ? words.map((w) => w.text).join("") : body.trim();
      results.push({ timeMs: startMs, durationMs: durMs, text, words });
      continue;
    }
    const fallback = parseLrcTimestampLine(trimmed);
    if (fallback) {
      results.push({ timeMs: fallback.timeMs, durationMs: 0, text: fallback.text, words: [] });
    }
  }
  return results.sort((a, b) => a.timeMs - b.timeMs);
}

export function parseTlyric(raw: string): TlyricLine[] {
  if (!raw || typeof raw !== "string") return [];
  const results: TlyricLine[] = [];
  for (const rawLine of raw.split(/\r?\n/)) {
    const parsed = parseLrcTimestampLine(rawLine);
    if (parsed && parsed.text) results.push(parsed);
  }
  return results.sort((a, b) => a.timeMs - b.timeMs);
}

export function matchTlyricLine(tlyricLines: TlyricLine[], timeMs: number, toleranceMs = 500): string | null {
  let bestText: string | null = null;
  let bestDiff = toleranceMs + 1;
  for (const entry of tlyricLines) {
    const diff = Math.abs(entry.timeMs - timeMs);
    if (diff <= toleranceMs && diff < bestDiff) {
      bestDiff = diff;
      bestText = entry.text;
    }
  }
  return bestText;
}

function readKlyricWords(line: SyncedLine): KlyricWord[] {
  const raw = (line as { words?: unknown }).words;
  if (!Array.isArray(raw)) return [];
  const words: KlyricWord[] = [];
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const obj = entry as Record<string, unknown>;
    const startMs = Number(obj.start_ms ?? obj.startMs ?? 0);
    const durationMs = Number(obj.duration_ms ?? obj.durationMs ?? 0);
    const text = typeof obj.text === "string" ? obj.text : "";
    if (Number.isFinite(startMs) && Number.isFinite(durationMs) && text) {
      words.push({ start_ms: startMs, duration_ms: durationMs, text });
    }
  }
  return words;
}

function readTranslationText(line: SyncedLine): string | null {
  const raw = (line as { translation?: unknown }).translation;
  return typeof raw === "string" && raw.trim().length > 0 ? raw.trim() : null;
}

function renderKaraokeWords(words: KlyricWord[], effectivePosMs: number) {
  return (
    <span>
      {words.map((word, idx) => {
        const endMs = word.start_ms + Math.max(0, word.duration_ms);
        const isDone = effectivePosMs >= endMs;
        const isActive = effectivePosMs >= word.start_ms && effectivePosMs < endMs;
        if (isDone) {
          return (
            <span key={idx} data-testid="klyric-word" style={{ color: "var(--deckify-accent, #1DB954)" }}>
              {word.text}
            </span>
          );
        }
        if (isActive && word.duration_ms > 0) {
          const pct = Math.min(100, Math.max(0, ((effectivePosMs - word.start_ms) / word.duration_ms) * 100));
          return (
            <span
              key={idx}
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
          <span key={idx} data-testid="klyric-word" style={{ color: "var(--deckify-text, #FFFFFF)", opacity: 0.7 }}>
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
  const hasOffset = trackOffsetMs !== 0;
  return (
    <Focusable
      flow-children="horizontal"
      style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 16 }}
    >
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
      {showRomanizeToggle && (
        <InteractiveRow
          active={romanizeEnabled}
          onClick={() => onToggleRomanize?.()}
          style={{
            ...COMPACT_TOGGLE_BASE,
            fontWeight: 700,
            color: romanizeEnabled ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.85)",
            background: romanizeEnabled ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "rgba(255,255,255,0.08)",
          }}
        >
          <FaLanguage size={12} style={{ marginRight: 4 }} />
          Romanize
        </InteractiveRow>
      )}
      <InteractiveRow
        data-testid="lyrics-karaoke-toggle"
        active={karaokeEnabled}
        onClick={() => onToggleKaraoke?.()}
        style={{
          ...COMPACT_TOGGLE_BASE,
          color: karaokeEnabled ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.85)",
          background: karaokeEnabled ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "rgba(255,255,255,0.08)",
          border: karaokeEnabled ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid transparent",
        }}
      >
        <FaMicrophone size={11} style={{ marginRight: 4 }} />
        {translate("lyrics.karaokeToggle")}
      </InteractiveRow>
      <InteractiveRow
        data-testid="lyrics-translation-toggle"
        active={translationEnabled}
        onClick={() => onToggleTranslation?.()}
        style={{
          ...COMPACT_TOGGLE_BASE,
          color: translationEnabled ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.85)",
          background: translationEnabled ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "rgba(255,255,255,0.08)",
          border: translationEnabled ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid transparent",
        }}
      >
        <FaLanguage size={12} style={{ marginRight: 4 }} />
        {translate("lyrics.translationToggle")}
      </InteractiveRow>
      <span style={{ marginLeft: "auto", fontSize: 12, opacity: 0.55 }}>
        X -0.5s · Y +0.5s
      </span>
    </Focusable>
  );
};

function renderLyricLineContent(
  text: string,
  romanized: string | null | undefined,
  romanizeEnabled: boolean,
  displayStyle: "dual" | "romanized_only",
  options?: {
    isCurrent?: boolean;
    karaokeEnabled?: boolean;
    words?: KlyricWord[];
    effectivePosMs?: number;
    translationEnabled?: boolean;
    translation?: string | null;
  },
) {
  const useKaraoke = Boolean(options?.isCurrent && options?.karaokeEnabled && options?.words && options.words.length > 0);
  const primaryNode = useKaraoke
    ? renderKaraokeWords(options!.words!, options!.effectivePosMs ?? 0)
    : text;
  const showRomanized = Boolean(romanizeEnabled && romanized);
  const showTranslation = Boolean(options?.translationEnabled && options?.translation);

  if (!showRomanized && !showTranslation) {
    return primaryNode;
  }
  if (showRomanized && displayStyle === "romanized_only" && !showTranslation) {
    return romanized;
  }
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      <span>{showRomanized && displayStyle === "romanized_only" ? romanized : primaryNode}</span>
      {showRomanized && displayStyle !== "romanized_only" && (
        <span style={{ fontSize: 12, fontWeight: 400, opacity: 0.72, lineHeight: 1.3 }}>
          {romanized}
        </span>
      )}
      {showTranslation && (
        <span
          data-testid="tlyric-line"
          style={{
            fontSize: 12,
            fontWeight: 400,
            lineHeight: 1.4,
            color: "var(--deckify-text-muted, #B8BCBF)",
            opacity: options?.isCurrent ? 0.95 : 0.65,
          }}
        >
          {options!.translation}
        </span>
      )}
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
            {renderLyricLineContent(line, plainRomanizedLines[idx], true, romanizeDisplayStyle)}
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

const SyncedLyricsList: FC<SyncedLyricsListProps> = ({
  syncedLyrics,
  currentLineIndex,
  clockController,
  activeLineRef,
  onSeekPlayback,
  trackOffsetMs,
  sinkLatencyOffsetMs = 0,
  romanizeEnabled,
  romanizeDisplayStyle,
  karaokeEnabled = true,
  translationEnabled = false,
}) => {
  const livePositionMs = useClockPosition(
    clockController as Pick<PlaybackClockController, "positionMs" | "subscribe"> | null | undefined,
    0,
  );
  const clampedSinkLatency = Math.min(500, Math.max(-500, Number.isFinite(sinkLatencyOffsetMs) ? sinkLatencyOffsetMs : 0));
  const effectivePosMs = livePositionMs - trackOffsetMs - clampedSinkLatency;
  let effectiveLineIndex = currentLineIndex;
  if (clockController && syncedLyrics.length > 0) {
    let idx = -1;
    for (let i = 0; i < syncedLyrics.length; i++) {
      if (effectivePosMs >= syncedLyrics[i].timeMs) idx = i;
      else break;
    }
    effectiveLineIndex = idx;
  }

  const localActiveRef = useRef<HTMLDivElement | null>(null);
  const resolvedRef = activeLineRef ?? localActiveRef;

  useEffect(() => {
    const el = resolvedRef.current;
    if (el && typeof el.scrollIntoView === "function") {
      el.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }, [effectiveLineIndex, resolvedRef]);

  return (
    <div style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", gap: 8, padding: "24px 0" }}>
      {syncedLyrics.map((line, idx) => {
        const isCurrent = idx === effectiveLineIndex;
        const words = isCurrent && karaokeEnabled ? readKlyricWords(line) : undefined;
        const translation = translationEnabled ? readTranslationText(line) : null;
        return (
          <div key={idx} ref={isCurrent ? resolvedRef : undefined} data-active={isCurrent ? "true" : "false"}>
            <InteractiveRow
              onClick={() => onSeekPlayback(Math.max(0, line.timeMs + trackOffsetMs))}
              active={isCurrent}
              style={{
                fontSize: isCurrent ? "calc(20px * var(--deckify-scale, 1))" : "calc(14px * var(--deckify-scale, 1))",
                fontWeight: isCurrent ? 700 : 400,
                color: isCurrent ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text-muted, rgba(255,255,255,0.62))",
                background: isCurrent ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.15)" : "transparent",
                padding: "8px 12px",
              }}
            >
              {renderLyricLineContent(line.text, line.romanized, romanizeEnabled, romanizeDisplayStyle, {
                isCurrent,
                karaokeEnabled,
                words,
                effectivePosMs,
                translationEnabled,
                translation,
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

export const LyricsTab: FC<LyricsTabProps> = ({
  trackName,
  clockController,
  artistName,
  lyricsSource,
  lyricsCached = false,
  handleNextLyricsSource,
  onSelectLyricsSource,
  loadingLyrics,
  syncedLyrics,
  plainLyrics,
  plainRomanizedLines,
  currentLineIndex,
  activeLineRef,
  onSeekPlayback,
  trackOffsetMs = 0,
  sinkLatencyOffsetMs = 0,
  onNudgeOffset,
  onResetOffset,
  romanizeEnabled = false,
  romanizeDisplayStyle = "dual",
  onToggleRomanize,
  karaokeEnabled: karaokeEnabledProp,
  translationEnabled: translationEnabledProp,
  onToggleKaraoke,
  onToggleTranslation,
  travelModeEnabled = false,
  featureStatuses,
}) => {
  const [localKaraoke, setLocalKaraoke] = useState(true);
  const [localTranslation, setLocalTranslation] = useState(false);

  const effectiveKaraoke = karaokeEnabledProp ?? localKaraoke;
  const effectiveTranslation = translationEnabledProp ?? localTranslation;

  const handleToggleKaraoke = () => {
    const next = !effectiveKaraoke;
    if (onToggleKaraoke) {
      onToggleKaraoke();
    } else {
      setLocalKaraoke(next);
    }
    void Promise.resolve(rpcClient.setSetting("lyrics_karaoke_enabled", next)).catch(() => {});
  };

  const handleToggleTranslation = () => {
    const next = !effectiveTranslation;
    if (onToggleTranslation) {
      onToggleTranslation();
    } else {
      setLocalTranslation(next);
    }
    void Promise.resolve(rpcClient.setSetting("lyrics_translation_enabled", next)).catch(() => {});
  };

  const controllerRef: { current: AbortController | null } = { current: null };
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
      {renderLyricsHeader({
        trackName,
        artistName,
        lyricsSource,
        lyricsCached,
        travelModeEnabled,
        handleNextLyricsSource: safeNextLyricsSource,
      })}
      {renderLyricsSourcesBar(lyricsSource, safeSelectLyricsSource)}
      <LyricsNudgeToolbar
        trackOffsetMs={trackOffsetMs}
        onNudgeOffset={onNudgeOffset}
        onResetOffset={onResetOffset}
        romanizeEnabled={effectiveRomanizeEnabled}
        showRomanizeToggle={romanizeModuleActive}
        onToggleRomanize={onToggleRomanize}
        karaokeEnabled={effectiveKaraoke}
        translationEnabled={effectiveTranslation}
        onToggleKaraoke={handleToggleKaraoke}
        onToggleTranslation={handleToggleTranslation}
      />
      {loadingLyrics ? (
        <SkeletonLyrics />
      ) : syncedLyrics.length > 0 ? (
        <SyncedLyricsList
          syncedLyrics={syncedLyrics}
          currentLineIndex={currentLineIndex}
          clockController={clockController}
          activeLineRef={activeLineRef}
          onSeekPlayback={onSeekPlayback}
          trackOffsetMs={trackOffsetMs}
          sinkLatencyOffsetMs={sinkLatencyOffsetMs}
          romanizeEnabled={effectiveRomanizeEnabled}
          romanizeDisplayStyle={romanizeDisplayStyle}
          karaokeEnabled={effectiveKaraoke}
          translationEnabled={effectiveTranslation}
        />
      ) : (
        <PlainLyricsBody
          plainLyrics={plainLyrics}
          plainRomanizedLines={plainRomanizedLines}
          romanizeEnabled={effectiveRomanizeEnabled}
          romanizeDisplayStyle={romanizeDisplayStyle}
        />
      )}
    </div>
  );
};
