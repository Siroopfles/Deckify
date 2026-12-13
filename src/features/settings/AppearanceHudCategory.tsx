import { FC } from "react";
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
  );

  return entries;
}

export const AppearanceHudCategory: FC<AppearanceHudCategoryProps> = (props) => (
  <>
    {buildAppearanceHudEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
