import type { SyncedLine } from "../../contracts/types";
import { readTranslationText } from "../../features/playback/lyricsParsing";

export interface OverlayLyricDisplayResult {
  displayLyricText: string;
  lyricDisplayKey: string;
  hasActiveLine: boolean;
  activeRomanized?: string;
  showDualRomanized: boolean;
  showSingleRomanized: boolean;
  activeTranslation?: string;
  showTranslation: boolean;
}

function makeStaticLyricDisplay(
  displayLyricText: string,
  lyricDisplayKey: string,
): OverlayLyricDisplayResult {
  return {
    displayLyricText,
    lyricDisplayKey,
    hasActiveLine: false,
    activeRomanized: undefined,
    showDualRomanized: false,
    showSingleRomanized: false,
    activeTranslation: undefined,
    showTranslation: false,
  };
}

function buildActiveLyricDisplay(params: {
  activeLine: SyncedLine;
  activeLineIndex: number;
  effectiveRomanizeOverlayEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
  effectiveTranslationOverlayEnabled: boolean;
}): OverlayLyricDisplayResult {
  const {
    activeLine, activeLineIndex, effectiveRomanizeOverlayEnabled,
    romanizeDisplayStyle, effectiveTranslationOverlayEnabled,
  } = params;
  const activeRomanized = effectiveRomanizeOverlayEnabled ? (activeLine.romanized || undefined) : undefined;
  const isRomanizedOnly = romanizeDisplayStyle === "romanized_only";
  const activeTranslation = effectiveTranslationOverlayEnabled
    ? (readTranslationText(activeLine) ?? undefined)
    : undefined;
  return {
    displayLyricText: activeRomanized && isRomanizedOnly ? activeRomanized : activeLine.text,
    lyricDisplayKey: `line-${activeLineIndex}-${activeLine.time_ms}`,
    hasActiveLine: true,
    activeRomanized,
    showDualRomanized: Boolean(activeRomanized && !isRomanizedOnly),
    showSingleRomanized: Boolean(activeRomanized && isRomanizedOnly),
    activeTranslation,
    showTranslation: Boolean(activeTranslation),
  };
}

export function computeLyricDisplay(params: {
  syncedLyrics: SyncedLine[];
  lyricsLoaded: boolean;
  activeLineIndex: number;
  effectiveRomanizeOverlayEnabled: boolean;
  romanizeDisplayStyle: "dual" | "romanized_only";
  effectiveTranslationOverlayEnabled?: boolean;
}): OverlayLyricDisplayResult {
  const {
    syncedLyrics, lyricsLoaded, activeLineIndex,
    effectiveRomanizeOverlayEnabled, romanizeDisplayStyle,
    effectiveTranslationOverlayEnabled = false,
  } = params;
  if (syncedLyrics.length === 0 && lyricsLoaded) {
    return makeStaticLyricDisplay("No synced lyrics", "no-synced-lyrics");
  }
  const activeLine = lyricsLoaded ? syncedLyrics[activeLineIndex] : undefined;
  if (!activeLine) {
    return makeStaticLyricDisplay("♪ •••", "placeholder");
  }
  return buildActiveLyricDisplay({
    activeLine,
    activeLineIndex,
    effectiveRomanizeOverlayEnabled,
    romanizeDisplayStyle,
    effectiveTranslationOverlayEnabled,
  });
}
