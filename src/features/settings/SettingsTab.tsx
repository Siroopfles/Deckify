import { FC, useCallback, useMemo, useState } from "react";
import { Focusable, TextField } from "@decky/ui";
import type { AccentThemeMode } from "../../contracts/types";
import { GAMEPAD_BUTTON } from "../../core/chords";
import { syncThemeFromState } from "../../core/themeBus";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import {
  COMPACT_BTN_STYLE,
  SettingsTabProps,
  firstDefined,
  getTextFieldValue,
  useChordBindingsSave,
  useSettingsTabController,
} from "./settingsCards";
import {
  SETTINGS_CATEGORIES,
  SettingsCategoryId,
  SettingsEntry,
  cycleSettingsCategory,
  filterSettingsEntries,
  getLastSettingsCategory,
  setLastSettingsCategory,
} from "./settingsRegistry";
import { GeneralCategory, buildGeneralEntries } from "./GeneralCategory";
import { PlaybackEngineCategory, buildPlaybackEngineEntries } from "./PlaybackEngineCategory";
import { AudioDspCategory, buildAudioDspEntries } from "./AudioDspCategory";
import { AppearanceHudCategory, buildAppearanceHudEntries } from "./AppearanceHudCategory";
import { ControlsChordsCategory, buildControlsChordsEntries } from "./ControlsChordsCategory";
import { SystemStorageCategory, buildSystemStorageEntries } from "./SystemStorageCategory";

// Preserve existing public exports for DeckifyExpandedModal.tsx and SettingsTab.test.tsx
export {
  BulkDeleteConfirmModal,
  CrossfadeSettingRow,
  OfflineTravelSection,
  type SettingsTabProps,
} from "./settingsCards";

function getActiveArtworkUrl(status: SettingsTabProps["status"]): string | null {
  const track = status?.track ?? status?.track_meta;
  return track?.artwork_url ?? track?.image_url ?? null;
}

function getCategoryLabelKey(categoryId: SettingsCategoryId) {
  /* v8 ignore start -- defensive fallback for unknown category id */
  return (
    SETTINGS_CATEGORIES.find((cat) => cat.id === categoryId)?.labelKey ??
    "settingsCategories.general"
  );
  /* v8 ignore stop -- end defensive fallback for unknown category id */
}

function resolveTriggerDirection(event: unknown): 1 | -1 | 0 {
  const btn = (event as { detail?: { button?: unknown } } | undefined)?.detail?.button;
  if (btn === GAMEPAD_BUTTON.TRIGGER_LEFT || btn === "L2" || btn === "TRIGGER_LEFT" || btn === "SECONDARY_LEFT") {
    return -1;
  }
  if (btn === GAMEPAD_BUTTON.TRIGGER_RIGHT || btn === "R2" || btn === "TRIGGER_RIGHT" || btn === "SECONDARY_RIGHT") {
    return 1;
  }
  return 0;
}

function renderSettingsCategoryPanel(input: {
  activeCategory: SettingsCategoryId;
  props: SettingsTabProps;
  status: SettingsTabProps["status"];
  ecoStatus: SettingsTabProps["ecoStatus"];
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: SettingsTabProps["showToast"];
  refreshStatus: SettingsTabProps["refreshStatus"];
  onLaunchOnboarding: SettingsTabProps["onLaunchOnboarding"];
  handleSelectAccentTheme: (mode: AccentThemeMode) => void;
  onPhase21: (key: string, val: unknown) => void;
  currentChordBindings: ReturnType<typeof useChordBindingsSave>["currentChordBindings"];
  handleSaveChordBindings: ReturnType<typeof useChordBindingsSave>["handleSaveChordBindings"];
}) {
  const { activeCategory, props, status, ecoStatus, c, t, showToast, refreshStatus, onLaunchOnboarding, handleSelectAccentTheme, onPhase21, currentChordBindings, handleSaveChordBindings } = input;
  switch (activeCategory) {
    case "general":
      return <GeneralCategory status={status} c={c} t={t} showToast={showToast} onLaunchOnboarding={onLaunchOnboarding} />;
    case "playback_engine":
      return <PlaybackEngineCategory status={status} c={c} t={t} showToast={showToast} refreshStatus={refreshStatus} />;
    case "audio_dsp":
      return <AudioDspCategory status={status} c={c} t={t} showToast={showToast} refreshStatus={refreshStatus} />;
    case "appearance_hud":
      return <AppearanceHudCategory status={status} ecoStatus={ecoStatus} c={c} showToast={showToast} refreshStatus={refreshStatus} onSelectAccentTheme={handleSelectAccentTheme} onPhase21={onPhase21} />;
    case "controls_chords":
      return <ControlsChordsCategory status={status} c={c} t={t} currentChordBindings={currentChordBindings} handleSaveChordBindings={handleSaveChordBindings} showToast={showToast} refreshStatus={refreshStatus} />;
    case "system_storage":
      return <SystemStorageCategory props={props} status={status} c={c} t={t} showToast={showToast} refreshStatus={refreshStatus} />;
  }
}

const SETTINGS_SEARCH_STYLE = `
  [data-deckify-settings-search="true"] input,
  [data-deckify-settings-search="true"] input:focus {
    background: var(--deckify-surface, rgba(255,255,255,0.08)) !important;
    color: var(--deckify-text, #FFFFFF) !important;
    border: 1px solid rgba(255,255,255,0.14) !important;
    border-radius: 6px !important;
    box-shadow: none !important;
  }
  [data-deckify-settings-search="true"] input:focus {
    border-color: var(--deckify-accent, #4472D5) !important;
  }
`;

function renderSearchResultsView(searchResults: SettingsEntry[], t: ReturnType<typeof useTranslation>["t"]) {
  return (
    <div data-testid="settings-search-results">
      {searchResults.length === 0 ? (
        <p data-testid="settings-search-empty" style={{ fontSize: 13, color: "var(--deckify-text-muted, #B8BCBF)", padding: "12px 0" }}>
          {t("settingsCategories.noSearchResults")}
        </p>
      ) : (
        searchResults.map((entry) => (
          <div key={entry.id} data-testid={`settings-search-match-${entry.id}`}>
            <div data-testid={`settings-search-category-label-${entry.id}`} style={{ fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: "0.04em", color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 4 }}>
              {t(getCategoryLabelKey(entry.categoryId))}
            </div>
            {entry.node}
          </div>
        ))
      )}
    </div>
  );
}

function useSettingsSearchEntries(input: {
  isSearching: boolean;
  trimmedQuery: string;
  props: SettingsTabProps;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  handleSelectAccentTheme: (mode: AccentThemeMode) => void;
  onPhase21: (key: string, val: unknown) => void;
  currentChordBindings: ReturnType<typeof useChordBindingsSave>["currentChordBindings"];
  handleSaveChordBindings: ReturnType<typeof useChordBindingsSave>["handleSaveChordBindings"];
}) {
  const { isSearching, trimmedQuery, props, c, t, handleSelectAccentTheme, onPhase21, currentChordBindings, handleSaveChordBindings } = input;
  const { status, ecoStatus, refreshStatus, showToast, onLaunchOnboarding } = props;
  return useMemo((): SettingsEntry[] => {
    if (!isSearching) return [];
    return filterSettingsEntries([
      ...buildGeneralEntries({ status, c, t, showToast, onLaunchOnboarding }),
      ...buildPlaybackEngineEntries({ status, c, t, showToast, refreshStatus }),
      ...buildAudioDspEntries({ status, c, t, showToast, refreshStatus }),
      ...buildAppearanceHudEntries({ status, ecoStatus, c, showToast, refreshStatus, onSelectAccentTheme: handleSelectAccentTheme, onPhase21 }),
      ...buildControlsChordsEntries({ status, c, t, currentChordBindings, handleSaveChordBindings, showToast, refreshStatus }),
      ...buildSystemStorageEntries({ props, status, c, t, showToast, refreshStatus }),
    ], trimmedQuery);
  }, [isSearching, trimmedQuery, status, ecoStatus, c, t, showToast, refreshStatus, onLaunchOnboarding, handleSelectAccentTheme, onPhase21, currentChordBindings, handleSaveChordBindings, props]);
}

export const SettingsTab: FC<SettingsTabProps> = (props) => {
  const { status, ecoStatus, refreshStatus, showToast, onLaunchOnboarding } = props;
  const c = useSettingsTabController(props);
  const { handlePhase21Setting } = c;
  const { t } = useTranslation();

  const [activeCategory, setActiveCategoryState] = useState<SettingsCategoryId>(() => getLastSettingsCategory());
  const [searchQuery, setSearchQuery] = useState("");
  const selectCategory = useCallback((id: SettingsCategoryId) => { setLastSettingsCategory(id); setActiveCategoryState(id); }, []);
  const cycleCategory = useCallback((direction: 1 | -1) => {
    setActiveCategoryState((prev) => { const next = cycleSettingsCategory(prev, direction); setLastSettingsCategory(next); return next; });
  }, []);
  const handleButtonDown = useCallback((event: unknown) => {
    const dir = resolveTriggerDirection(event);
    if (dir !== 0) {
      (event as { preventDefault?: () => void; stopPropagation?: () => void } | undefined)?.preventDefault?.();
      (event as { preventDefault?: () => void; stopPropagation?: () => void } | undefined)?.stopPropagation?.();
      cycleCategory(dir);
    }
  }, [cycleCategory]);

  const effectiveEcoStatus = firstDefined([ecoStatus, c.liveEcoStatus, status?.eco_status], null);
  const activeArtworkUrl = getActiveArtworkUrl(status);
  const animationsSuspended = Boolean(effectiveEcoStatus?.animations_suspended);
  const handleSelectAccentTheme = useCallback((mode: AccentThemeMode) => {
    void syncThemeFromState({ accentTheme: mode, artworkUrl: activeArtworkUrl, animationsSuspended });
    void handlePhase21Setting("accent_theme", mode);
  }, [activeArtworkUrl, handlePhase21Setting, animationsSuspended]);

  const { currentChordBindings, handleSaveChordBindings } = useChordBindingsSave({ localSettings: c.localSettings, status, setLocalSettings: c.setLocalSettings, refreshStatus, showToast });
  /* v8 ignore start -- callback passed down to Phase 21 settings cards */
  const onPhase21 = useCallback((key: string, val: unknown) => { void handlePhase21Setting(key, val); }, [handlePhase21Setting]);
  /* v8 ignore stop -- end callback passed down to Phase 21 settings cards */
  const trimmedQuery = searchQuery.trim();
  const isSearching = trimmedQuery.length > 0;
  const searchResults = useSettingsSearchEntries({ isSearching, trimmedQuery, props, c, t, handleSelectAccentTheme, onPhase21, currentChordBindings, handleSaveChordBindings });

  return (
    <Focusable flow-children="column" onButtonDown={handleButtonDown} {...({ vgp_onbuttondown: handleButtonDown } as Record<string, unknown>)} style={{ maxWidth: 960, width: "100%" }}>
      <style>{SETTINGS_SEARCH_STYLE}</style>
      <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 12 }}>{t("settings.pageTitle")}</h2>
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 12 }}>
        <div data-deckify-settings-search="true" style={{ flex: 1, minWidth: 0 }}>
          <TextField {...({ "data-testid": "settings-search-input" } as Record<string, unknown>)} value={searchQuery} onChange={(e: unknown) => setSearchQuery(getTextFieldValue(e))} bShowClearAction={false} placeholder={t("settingsCategories.searchPlaceholder")} />
        </div>
        {isSearching ? <DeckifyPillButton data-testid="settings-search-clear-btn" aria-label={t("settingsCategories.searchClear")} onClick={() => setSearchQuery("")} style={{ ...COMPACT_BTN_STYLE, padding: "6px 10px" }}>X</DeckifyPillButton> : null}
      </Focusable>
      <div data-testid="settings-category-pills-wrapper">
        <Focusable flow-children="horizontal" data-testid="settings-category-pills" style={{ display: "flex", flexWrap: "wrap", gap: 6, marginBottom: 16 }}>
          {SETTINGS_CATEGORIES.map((category) => {
            const isActive = !isSearching && activeCategory === category.id;
            return (
              <DeckifyPillButton key={category.id} data-testid={`settings-category-pill-${category.id}`} active={isActive} onClick={() => { if (isSearching) setSearchQuery(""); selectCategory(category.id); }} style={{ ...COMPACT_BTN_STYLE, fontSize: 12, fontWeight: isActive ? 700 : 500, padding: "6px 12px" }}>
                {t(category.labelKey)}
              </DeckifyPillButton>
            );
          })}
        </Focusable>
      </div>
      {isSearching ? renderSearchResultsView(searchResults, t) : (
        <div data-testid={`settings-category-panel-${activeCategory}`}>
          {renderSettingsCategoryPanel({ activeCategory, props, status, ecoStatus, c, t, showToast, refreshStatus, onLaunchOnboarding, handleSelectAccentTheme, onPhase21, currentChordBindings, handleSaveChordBindings })}
        </div>
      )}
    </Focusable>
  );
};
