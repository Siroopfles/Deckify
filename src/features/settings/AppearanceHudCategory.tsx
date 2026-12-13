import { FC } from "react";
import { Focusable, ToggleField } from "@decky/ui";
import { translate } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { CARD_STYLE } from "./StorageDashboardCard";
import type {
  AccentThemeMode,
  EcoStatusInfo,
  StatusResponse,
  TvAutoActivateMode,
  TvVisualizerStyle,
} from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import type { SettingsEntry } from "./settingsRegistry";
import {
  SettingsMap,
  TvSettingsCard,
  firstDefined,
  readBoolSetting,
  readNumSetting,
  readStrSetting,
  renderAccentThemeCard,
  renderEcoModeCard,
  renderOverlayHudSettingsCard,
  useSettingsTabController,
} from "./settingsCards";

export interface AppearanceHudCategoryProps {
  status: StatusResponse | null;
  ecoStatus?: EcoStatusInfo | null;
  c: ReturnType<typeof useSettingsTabController>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  onSelectAccentTheme: (mode: AccentThemeMode) => void;
  onPhase21: (key: string, val: unknown) => void;
}

export function buildAppearanceHudEntries({
  status,
  ecoStatus,
  c,
  showToast,
  refreshStatus,
  onSelectAccentTheme,
  onPhase21,
}: AppearanceHudCategoryProps): SettingsEntry[] {
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  const effectiveEcoStatus = firstDefined([ecoStatus, c.liveEcoStatus, status?.eco_status], null);

  const entries: SettingsEntry[] = [
    {
      id: "appearance-accent-theme",
      categoryId: "appearance_hud",
      title: "Accent Theme",
      keywords: "theme accent color spotify green dynamic album glow steamos blue appearance",
      node: renderAccentThemeCard(
        readStrSetting(ls, rs, "accent_theme", "spotify_green") as AccentThemeMode,
        onSelectAccentTheme,
      ),
    },
  ];

  if (isFeatureActive(c.effectiveFeatureStatuses, "eco")) {
    entries.push({
      id: "appearance-eco-mode",
      categoryId: "appearance_hud",
      title: "Eco Mode & Power Saving",
      keywords: "eco power battery oled suspend animation timeout sleep",
      node: renderEcoModeCard({
        ecoStatus: effectiveEcoStatus,
        ecoEnabled: readBoolSetting(ls, rs, "eco_mode_enabled", true),
        timeoutMinutes: readNumSetting(ls, rs, "eco_timeout_minutes", 15),
        sleepSpotifyClient: readBoolSetting(ls, rs, "eco_sleep_spotify_client", false),
        onUpdateSetting: onPhase21,
      }),
    });
  }

  entries.push(
    {
      id: "appearance-tv-settings",
      categoryId: "appearance_hud",
      title: "TV Split-View & Visualizer",
      keywords: "tv docked split view visualizer burn in guard bars hotplug",
      node: (
        <TvSettingsCard
          autoActivateMode={readStrSetting(ls, rs, "tv_auto_activate_mode", "off") as TvAutoActivateMode}
          visualizerEnabled={readBoolSetting(ls, rs, "tv_visualizer_enabled", true)}
          visualizerStyle={readStrSetting(ls, rs, "tv_visualizer_style", "left_bars") as TvVisualizerStyle}
          burnInGuardEnabled={readBoolSetting(ls, rs, "tv_burnin_guard_enabled", false)}
          tvConnected={Boolean(status?.tv_context?.is_tv_connected)}
          hardwareLabel={status?.tv_context?.hardware_label}
          onUpdateSetting={onPhase21}
        />
      ),
    },
    {
      id: "appearance-overlay-hud",
      categoryId: "appearance_hud",
      title: "Overlay HUD",
      keywords: "overlay hud position opacity duration in-game toast corner lyrics",
      node: renderOverlayHudSettingsCard({
        status,
        localSettings: ls,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
      }),
    },
    {
      id: "appearance-audio-features-lyrics",
      categoryId: "appearance_hud",
      title: "Audio Features & Lyrics",
      keywords: "bpm energy key camelot reccobeats fallback privacy lyrics translation tlyric karaoke netease",
      node: (
        <AudioFeaturesLyricsCard
          badgesEnabled={readBoolSetting(ls, rs, "audio_features_badges_enabled", true)}
          keyFormat={
            readStrSetting(ls, rs, "audio_features_key_format", "standard") === "camelot"
              ? "camelot"
              : "standard"
          }
          externalFallback={readBoolSetting(ls, rs, "audio_features_external_fallback", false)}
          translationDefault={readBoolSetting(ls, rs, "lyrics_translation_enabled", false)}
          onUpdateSetting={onPhase21}
        />
      ),
    },
  );

  return entries;
}

const AudioFeaturesLyricsCard: FC<{
  badgesEnabled: boolean;
  keyFormat: "standard" | "camelot";
  externalFallback: boolean;
  translationDefault: boolean;
  onUpdateSetting: (key: string, val: unknown) => void;
}> = ({ badgesEnabled, keyFormat, externalFallback, translationDefault, onUpdateSetting }) => (
  <div data-testid="audio-features-lyrics-card" style={CARD_STYLE}>
    <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 12px 0", color: "var(--deckify-accent, #1DB954)" }}>
      {translate("audioFeatures.settingsCardTitle")}
    </h3>
    <ToggleField
      label={translate("audioFeatures.showBadgesLabel")}
      checked={badgesEnabled}
      onChange={(val) => onUpdateSetting("audio_features_badges_enabled", val)}
    />
    <div style={{ margin: "8px 0 12px 0", opacity: badgesEnabled ? 1 : 0.5 }}>
      <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 6 }}>
        {translate("audioFeatures.keyFormatLabel")}
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(["standard", "camelot"] as const).map((fmt) => {
          const active = keyFormat === fmt;
          const labelKey = fmt === "standard" ? "audioFeatures.keyFormatStandard" : "audioFeatures.keyFormatCamelot";
          return (
            <DeckifyPillButton
              key={fmt}
              data-testid={`settings-key-format-${fmt}`}
              disabled={!badgesEnabled}
              onClick={() => onUpdateSetting("audio_features_key_format", fmt)}
              style={{
                minHeight: 36,
                width: "auto",
                padding: "6px 14px",
                fontSize: 12,
                fontWeight: 600,
                border: active ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.12)",
                background: active
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
                  : "var(--deckify-surface, rgba(255,255,255,0.06))",
                color: active ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
              }}
            >
              {translate(labelKey)}
            </DeckifyPillButton>
          );
        })}
      </Focusable>
    </div>
    <ToggleField
      label={translate("audioFeatures.externalFallbackLabel")}
      description={translate("audioFeatures.externalFallbackHint")}
      checked={externalFallback}
      onChange={(val) => onUpdateSetting("audio_features_external_fallback", val)}
    />
    <ToggleField
      label={translate("lyrics.translationDefaultLabel")}
      checked={translationDefault}
      onChange={(val) => onUpdateSetting("lyrics_translation_enabled", val)}
    />
  </div>
);

export const AppearanceHudCategory: FC<AppearanceHudCategoryProps> = (props) => (
  <>
    {buildAppearanceHudEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
