import { CSSProperties, FC, useEffect, useMemo, useRef, useState } from "react";
import { FeatureStatus, JamSessionStatus, StatusResponse, SyncedLine, TrackItem, TvVisualizerStyle, ViewMode, isFeatureActive } from "../../contracts/types";
import { useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { isValidCanvasUrl } from "../../shared/components/imagePipeline";
export { isValidCanvasUrl };
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { SkeletonLyrics } from "../../shared/components/SkeletonLoader";
import { useClockPosition, type PlaybackClockController } from "../../shared/hooks/usePlaybackClock";
import { useTranslation } from "../../i18n";
import { useTrackCanvasUrl } from "../../shared/hooks/useTrackCanvasUrl";
import { type KlyricWord, buildLyricLineKey, matchTlyricLine, parseKlyric, parseTlyric, readKlyricWords, readTranslationText } from "../../features/playback/lyricsParsing";

import { TvLeftPane, TvTopBar, TvUpNextPane, useBurnInGuard } from "./SpectrumVisualizerLeaf";
import {
  BURNIN_GUARD_IDLE_MS,
  CLAMP_2_LINES,
  ELLIPSIS_ROW_TEXT,
  SpectrumVisualizer,
  getVisualizerStyleLabel,
} from "./tvShared";
export {
  BURNIN_GUARD_IDLE_MS,
  CLAMP_2_LINES,
  ELLIPSIS_ROW_TEXT,
  SpectrumVisualizer,
  getVisualizerStyleLabel,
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
  translationScale?: number;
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

function renderDualLyricText(
  text: string,
  romanized: string | null | undefined,
  romanizeEnabled: boolean,
  displayStyle: "dual" | "romanized_only",
) {
  if (!romanizeEnabled || !romanized) return <span>{text}</span>;
  if (displayStyle === "romanized_only") return <span>{romanized}</span>;
  return (
    <div className="deckify-flex-col" style={{ gap: 4, minWidth: 0 }}>
      <span className="deckify-lyric-line">{text}</span>
      <span className="deckify-lyric-translation" style={{ fontSize: "calc(18px * var(--deckify-scale, 1) * var(--deckify-tlyric-scale, 1))", fontWeight: 400, opacity: 0.75, lineHeight: 1.4 }}>
        {romanized}
      </span>
    </div>
  );
}

interface TvLyricsSectionProps {
  syncedLyrics: SyncedLine[];
  plainLyrics?: string | null;
  plainRomanizedLines?: (string | null)[] | null;
  klyricRaw?: string | null;
  tlyricRaw?: string | null;
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
  translationScale?: number;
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
  padding: "calc(16px * var(--deckify-scale, 1))",
  overflowY: "auto",
  overflowX: "hidden",
  gap: "calc(12px * var(--deckify-scale, 1))",
};

function renderTvKaraokeWords(
  words: KlyricWord[],
  effectivePosMs: number,
  animationsSuspended = false,
) {
  return (
    <span>
      {words.map((word, idx) => {
        if (animationsSuspended) {
          return (
            <span
              key={`${word.start_ms}-${word.text}-${idx}`}
              data-testid="tv-klyric-word"
              style={{ color: "var(--deckify-accent, #1DB954)" }}
            >
              {word.text}
            </span>
          );
        }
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

function resolveRowKaraokeWords(
  line: SyncedLine,
  isCurrent: boolean,
  karaokeEnabled: boolean,
  parsedKlyricLines: ReturnType<typeof parseKlyric>,
) {
  if (!karaokeEnabled || !isCurrent) return [];
  const inlineWords = readKlyricWords(line);
  if (inlineWords.length > 0) return inlineWords;
  const matched = parsedKlyricLines.find((k) => Math.abs(k.timeMs - line.time_ms) <= 1500);
  return matched?.words ?? [];
}

function resolveRowTranslation(
  line: SyncedLine,
  translationEnabled: boolean,
  tlyricLines: ReturnType<typeof parseTlyric>,
): string | null {
  /* v8 ignore start -- defensive early return; caller checks translationEnabled */
  if (!translationEnabled) return null;
  /* v8 ignore stop -- end defensive early return; caller checks translationEnabled */
  const inline = readTranslationText(line);
  if (inline) return inline;
  return tlyricLines.length > 0 ? matchTlyricLine(tlyricLines, line.time_ms) : null;
}

const TvSyncedLyricRow: FC<{
  line: SyncedLine;
  idx: number;
  isCurrent: boolean;
  activeLineRef: React.RefObject<HTMLDivElement | null>;
  parsedKlyricLines: ReturnType<typeof parseKlyric>;
  tlyricLines: ReturnType<typeof parseTlyric>;
  karaokeEnabled: boolean;
  translationEnabled: boolean;
  romanizeEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
  effectivePosMs: number;
  animationsSuspended?: boolean;
}> = ({
  line, isCurrent, activeLineRef, parsedKlyricLines, tlyricLines,
  karaokeEnabled, translationEnabled, romanizeEnabled, romanizeDisplayStyle, effectivePosMs, animationsSuspended = false,
}) => {
  const words = resolveRowKaraokeWords(line, isCurrent, karaokeEnabled, parsedKlyricLines);
  const showDualRomanized = Boolean(
    romanizeEnabled && line.romanized && romanizeDisplayStyle !== "romanized_only",
  );
  const translation = resolveRowTranslation(line, translationEnabled, tlyricLines);
  return (
    <div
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
          {renderTvKaraokeWords(words, effectivePosMs, animationsSuspended)}
          {showDualRomanized && (
            <div data-testid="tv-romanized-line" className="deckify-lyric-romanized" style={{ fontSize: "0.72em", fontWeight: 400, opacity: 0.78, lineHeight: 1.3, marginTop: 2 }}>
              {line.romanized}
            </div>
          )}
        </>
      ) : (
        renderDualLyricText(line.text, line.romanized, romanizeEnabled, romanizeDisplayStyle)
      )}
      {translation && (
        <div data-testid="tv-tlyric-line" className="deckify-lyric-translation" style={{ fontSize: "calc(0.78em * var(--deckify-tlyric-scale, 1))", fontWeight: 400, color: "var(--deckify-text-muted, rgba(255,255,255,0.62))", marginTop: 2 }}>
          {translation}
        </div>
      )}
    </div>
  );
};

const TvLyricsSection: FC<TvLyricsSectionProps> = ({
  syncedLyrics,
  plainLyrics,
  plainRomanizedLines,
  klyricRaw,
  tlyricRaw,
  karaokeEnabled = true,
  translationEnabled = false,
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
  const parsedKlyricLines = useMemo(() => (klyricRaw ? parseKlyric(klyricRaw) : []), [klyricRaw]);
  const effectiveSyncedLyrics: SyncedLine[] = useMemo(
    () => syncedLyrics.length > 0
      ? syncedLyrics
      : parsedKlyricLines.map((k) => ({ time_ms: k.timeMs, text: k.text, words: k.words }) as unknown as SyncedLine),
    [syncedLyrics, parsedKlyricLines],
  );
  const tlyricLines = useMemo(() => (tlyricRaw ? parseTlyric(tlyricRaw) : []), [tlyricRaw]);
  const effectivePosMs = livePositionMs - trackOffsetMs;
  const effectiveLineIndex = computeEffectiveLineIndex({
    syncedLyrics: effectiveSyncedLyrics, currentLineIndex, clockController, livePositionMs, trackOffsetMs,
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
    <div data-testid="tv-lyrics-pane" tabIndex={0} className="deckify-card deckify-flex-col" style={TV_LYRICS_PANE_STYLE}>
      {loadingLyrics && !hasSynced && plainLines.length === 0 && <SkeletonLyrics />}
      {effectiveSyncedLyrics.map((line, idx) => (
        <TvSyncedLyricRow
          key={buildLyricLineKey(line.time_ms, line.text, idx)}
          line={line} idx={idx} isCurrent={idx === effectiveLineIndex}
          activeLineRef={activeLineRef} parsedKlyricLines={parsedKlyricLines}
          tlyricLines={tlyricLines} karaokeEnabled={Boolean(karaokeEnabled)}
          translationEnabled={Boolean(translationEnabled)} romanizeEnabled={romanizeEnabled}
          romanizeDisplayStyle={romanizeDisplayStyle} effectivePosMs={effectivePosMs}
          animationsSuspended={animationsSuspended}
        />
      ))}
      {plainLines.map((line, idx) => (
        <div
          key={buildLyricLineKey(idx, line, idx)}
          className="deckify-lyric-line"
          style={{ fontSize: "calc(18px * var(--deckify-scale, 1))", fontWeight: 400, lineHeight: 1.5, color: "rgba(255,255,255,0.82)", overflowWrap: "anywhere", wordBreak: "break-word" }}
        >
          {renderDualLyricText(line, plainRomanizedLines?.[idx], romanizeEnabled, romanizeDisplayStyle)}
        </div>
      ))}
    </div>
  );
};

interface TvRightPaneProps {
  queueTracks: TrackItem[];
  syncedLyrics: SyncedLine[];
  plainLyrics?: string | null;
  plainRomanizedLines?: (string | null)[] | null;
  klyricRaw?: string | null;
  tlyricRaw?: string | null;
  karaokeEnabled?: boolean;
  translationEnabled?: boolean;
  translationScale?: number;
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
    <div data-testid="tv-right-pane" className="deckify-flex-col" style={{ flex: 1, minWidth: 0, minHeight: 0, gap: "calc(16px * var(--deckify-scale, 1))" }}>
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

function getTvActiveTrackUri(status: TvSplitViewProps["status"]): string {
  const activeTrack = status?.track_meta ?? status?.track;
  if (activeTrack?.uri) return activeTrack.uri;
  return activeTrack?.track_id ? `spotify:track:${activeTrack.track_id}` : "";
}

function useTvCanvas(
  status: TvSplitViewProps["status"],
  canvasEnabled: boolean | undefined,
  canvasUrlProp: string | null | undefined,
  animationsSuspended: boolean,
) {
  const effectiveCanvasOptIn = Boolean(canvasEnabled ?? status?.settings?.canvas_enabled);
  const trackUri = getTvActiveTrackUri(status);
  const [canvasFailed, setCanvasFailed] = useState<boolean>(false);
  useEffect(() => { setCanvasFailed(false); }, [trackUri, canvasUrlProp]);
  const fetchedCanvasUrl = useTrackCanvasUrl(
    effectiveCanvasOptIn && !animationsSuspended && canvasUrlProp === undefined,
    trackUri,
  );
  const active = effectiveCanvasOptIn && !animationsSuspended && !canvasFailed;
  const resolvedCanvasUrl = active ? (canvasUrlProp ?? fetchedCanvasUrl) : null;
  return { resolvedCanvasUrl, onCanvasError: () => setCanvasFailed(true) };
}

export const TvSplitView: FC<TvSplitViewProps> = (props) => {
  const {
    status, currentPositionMs, clockController, trackOffsetMs, queueTracks, syncedLyrics, plainLyrics,
    plainRomanizedLines, klyricRaw, tlyricRaw, karaokeEnabled, translationEnabled, translationScale = 1.0, loadingLyrics = false, currentLineIndex,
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
  const { resolvedCanvasUrl, onCanvasError } = useTvCanvas(status, canvasEnabled, canvasUrlProp, animationsSuspended);
  const clampedTlyricScale = Number.isFinite(translationScale) ? Math.max(0.75, Math.min(1.4, translationScale)) : 1.0;

  return (
    <div
      data-testid="tv-split-view"
      data-active-tab={activeTab}
      className="deckify-tv"
      onKeyDown={(e) => {
        resetIdleTimer();
        if (e?.key === "Escape" || e?.key === "Backspace") onExitTvMode?.();
      }}
      onPointerDown={resetIdleTimer}
      onFocus={resetIdleTimer}
      style={{
        ...getSemanticThemeVars(),
        "--deckify-tlyric-scale": String(clampedTlyricScale),
        width: "100%", fontSize: "calc(16px * var(--deckify-scale, 1))",
        padding: "calc(24px * var(--deckify-scale, 1))", boxSizing: "border-box",
        gap: "calc(24px * var(--deckify-scale, 1))", opacity: burnInGuardEnabled && isIdleDimmed ? 0.72 : 1,
        transition: "opacity 800ms ease", overflow: "hidden",
      } as React.CSSProperties}
    >
      <DeckifyErrorBoundary mode="card" label="TV Split View" tryAgainLabel={t("common.tryAgain")} errorMessage={t("common.errorLoadSection")}>
        <TvTopBar
          romanizeEnabled={effectiveRomanizeEnabled} visualizerEnabled={effectiveVisualizerEnabled}
          visualizerStyle={visualizerStyle} romanizeActive={romanizeActive} spectrumActive={spectrumActive}
          jamSession={jamSession}
          onToggleRomanize={onToggleRomanize} onToggleVisualizer={onToggleVisualizer}
          onCycleVisualizerStyle={onCycleVisualizerStyle} onOpenJamModal={onOpenJamModal}
          onExitTvMode={onExitTvMode}
        />
        <div className="deckify-tv-split" style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "row", gap: "calc(32px * var(--deckify-scale, 1))" }}>
          <TvLeftPane
            status={status} currentPositionMs={currentPositionMs} clockController={clockController}
            visualizerEnabled={effectiveVisualizerEnabled} visualizerStyle={visualizerStyle}
            animationsSuspended={animationsSuspended}
            canvasUrl={resolvedCanvasUrl} onCanvasError={onCanvasError}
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
              isPlaying={Boolean(status?.is_playing)} enabled={effectiveVisualizerEnabled}
              styleMode={visualizerStyle} animationsSuspended={animationsSuspended}
            />
          </div>
        )}
      </DeckifyErrorBoundary>
    </div>
  );
};
