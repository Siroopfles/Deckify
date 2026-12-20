import type {
  AccentThemeMode,
  ChordBindingsMap,
  EqualizerPreset,
} from "../../contracts/types";
import { SETTINGS_META, type SettingFieldMeta } from "../../contracts/settingsMeta";
import {
  CHORD_ACTIONS,
  DEFAULT_CHORD_BINDINGS,
} from "../../core/chords";

export const LOCALE_LABELS: Record<string, string> = {
  en: "English",
  nl: "Nederlands",
  de: "Deutsch",
  fr: "Français",
  es: "Español",
  ja: "日本語",
  "zh-CN": "简体中文",
  ko: "한국어",
  "pt-BR": "Português (Brasil)",
};

export const EQ_PRESET_ROWS: Array<Array<{ id: EqualizerPreset; label: string }>> = [
  [
    { id: "flat", label: "Flat" },
    { id: "bass", label: "Bass Boost" },
    { id: "vocal", label: "Vocal Clarity" },
    { id: "gaming", label: "Gaming Balance" },
  ],
  [
    { id: "deck_speakers", label: "Deck Speakers" },
    { id: "tv_soundbar", label: "TV / Soundbar" },
    { id: "late_night", label: "Late Night" },
    { id: "custom", label: "Custom" },
  ],
];

export const ACCENT_THEME_OPTIONS: Array<{ id: AccentThemeMode; label: string; dotColor: string }> = [
  { id: "spotify_green", label: "Classic Spotify Green", dotColor: "#1DB954" },
  { id: "dynamic_album", label: "Dynamic Album Glow", dotColor: "var(--deckify-accent, #1DB954)" },
  { id: "steamos_blue", label: "SteamOS Deck Blue", dotColor: "#1A9FFF" },
];

export function getSettingMeta(key: string): SettingFieldMeta | undefined {
  return SETTINGS_META[key];
}

export function clampFromMeta(key: string, val: number, round = true): number {
  const meta = SETTINGS_META[key];
  const min = meta?.min ?? val;
  const max = meta?.max ?? val;
  const numeric = round ? Math.round(val) : val;
  return Math.min(max, Math.max(min, numeric));
}

export function buildFullChordBindings(
  next: ChordBindingsMap,
  fallback: ChordBindingsMap,
): ChordBindingsMap {
  const full: ChordBindingsMap = {};
  for (const action of CHORD_ACTIONS) {
    const candidate = next[action.id] ?? fallback[action.id] ?? DEFAULT_CHORD_BINDINGS[action.id];
    full[action.id] = Array.isArray(candidate)
      ? [...candidate]
      : [...DEFAULT_CHORD_BINDINGS[action.id]];
  }
  return full;
}
