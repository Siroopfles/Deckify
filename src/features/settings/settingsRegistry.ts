import type { ReactNode } from "react";
import type { TranslationKey } from "../../i18n/types";

export type SettingsCategoryId =
  | "general"
  | "playback_engine"
  | "audio_dsp"
  | "appearance_hud"
  | "controls_chords"
  | "system_storage";

export interface SettingsCategoryDef {
  id: SettingsCategoryId;
  labelKey: TranslationKey;
}

export const SETTINGS_CATEGORIES: readonly SettingsCategoryDef[] = [
  { id: "general", labelKey: "settingsCategories.general" },
  { id: "playback_engine", labelKey: "settingsCategories.playbackEngine" },
  { id: "audio_dsp", labelKey: "settingsCategories.audioDsp" },
  { id: "appearance_hud", labelKey: "settingsCategories.appearanceHud" },
  { id: "controls_chords", labelKey: "settingsCategories.controlsChords" },
  { id: "system_storage", labelKey: "settingsCategories.systemStorage" },
];

/** A single searchable settings card rendered inside a category. */
export interface SettingsEntry {
  id: string;
  categoryId: SettingsCategoryId;
  /** Human readable card title (also searched). */
  title: string;
  /** Extra lowercase-insensitive search terms. */
  keywords?: string;
  node: ReactNode;
}

// D-04: remembered in-memory for the session only; resets to "general" on full restart.
let lastSettingsCategory: SettingsCategoryId = "general";

export function isSettingsCategoryId(value: unknown): value is SettingsCategoryId {
  return SETTINGS_CATEGORIES.some((c) => c.id === value);
}

export function getLastSettingsCategory(): SettingsCategoryId {
  return lastSettingsCategory;
}

export function setLastSettingsCategory(id: SettingsCategoryId): void {
  if (isSettingsCategoryId(id)) lastSettingsCategory = id;
}

export function matchesSearch(
  entry: Pick<SettingsEntry, "title" | "keywords">,
  query: string,
): boolean {
  const needle = query.trim().toLowerCase();
  if (!needle) return true;
  const haystack = `${entry.title} ${entry.keywords ?? ""}`.toLowerCase();
  return needle.split(/\s+/).every((token) => haystack.includes(token));
}

export function filterSettingsEntries(entries: SettingsEntry[], query: string): SettingsEntry[] {
  return entries.filter((entry) => matchesSearch(entry, query));
}

/** Cycle to the previous/next category (wraps around). */
export function cycleSettingsCategory(
  current: SettingsCategoryId,
  direction: 1 | -1,
): SettingsCategoryId {
  const idx = SETTINGS_CATEGORIES.findIndex((c) => c.id === current);
  const base = idx < 0 ? 0 : idx;
  const next = (base + direction + SETTINGS_CATEGORIES.length) % SETTINGS_CATEGORIES.length;
  return SETTINGS_CATEGORIES[next].id;
}
