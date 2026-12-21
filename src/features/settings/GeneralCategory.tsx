import { FC } from "react";
import { Focusable } from "@decky/ui";
import type { StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { type UiLanguageSetting, useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { LocalMusicFoldersCard } from "../local/LocalMusicTab";
import { AccountsCard } from "./AccountsCard";
import type { SettingsEntry } from "./settingsRegistry";
import {
  COMPACT_BTN_STYLE,
  SettingsMap,
  readStrSetting,
  renderStatsSettingsCard,
  renderSteamMenuPositionCard,
  renderUiLanguageCard,
  useSettingsTabController,
} from "./settingsCards";

export interface GeneralCategoryProps {
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
  onLaunchOnboarding?: () => void;
}

function buildSetupWizardEntry(
  t: ReturnType<typeof useTranslation>["t"],
  onLaunchOnboarding: () => void,
): SettingsEntry {
  return {
    id: "general-setup-wizard",
    categoryId: "general",
    title: t("settingsCategories.runSetupWizard"),
    keywords: "onboarding setup wizard welcome first run guide tour",
    node: (
      <div
        data-testid="run-setup-wizard-card"
        style={{
          marginBottom: 20,
          padding: 14,
          borderRadius: 10,
          background: "var(--deckify-surface, rgba(255,255,255,0.04))",
        }}
      >
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
          {t("onboarding.title")}
        </h3>
        <p style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 10 }}>
          {t("onboarding.doneSummary")}
        </p>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
          <DeckifyPillButton
            data-testid="run-setup-wizard-btn"
            onClick={() => onLaunchOnboarding()}
            style={COMPACT_BTN_STYLE}
          >
            {t("settingsCategories.runSetupWizard")}
          </DeckifyPillButton>
        </Focusable>
      </div>
    ),
  };
}

export function buildGeneralEntries({
  status,
  c,
  t,
  showToast,
  onLaunchOnboarding,
}: GeneralCategoryProps): SettingsEntry[] {
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  const entries: SettingsEntry[] = [
    {
      id: "general-accounts",
      categoryId: "general",
      title: t("accounts.cardTitle"),
      keywords: "account profile switch multi spotify steam link login user",
      node: <AccountsCard showToast={showToast} />,
    },
    {
      id: "general-local-music-folders",
      categoryId: "general",
      title: t("localMusic.foldersTitle"),
      keywords: "local music folder path sd card mp3 flac scan",
      node: <LocalMusicFoldersCard showToast={showToast} />,
    },
    {
      id: "general-ui-language",
      categoryId: "general",
      title: t("settings.uiLanguage"),
      keywords: "language locale translation english dutch german french spanish japanese chinese korean portuguese auto",
      node: renderUiLanguageCard({
        currentUiLang: readStrSetting(ls, rs, "ui_language", "auto") as UiLanguageSetting,
        updateSetting: c.updateSetting,
        t,
      }),
    },
    {
      id: "general-steam-menu-position",
      categoryId: "general",
      title: "Steam Main Menu Position",
      keywords: "steam side menu position order sidebar 1 9",
      node: renderSteamMenuPositionCard({
        steamMenuPos: c.steamMenuPos,
        setSteamMenuPos: c.setSteamMenuPos,
        showToast,
      }),
    },
  ];

  if (isFeatureActive(c.effectiveFeatureStatuses, "stats")) {
    entries.push({
      id: "general-stats",
      categoryId: "general",
      title: "Listening Stats & Wrapped",
      keywords: "stats wrapped history listening reset tracking analytics",
      node: renderStatsSettingsCard({
        status,
        localSettings: ls,
        showResetStatsModal: c.showResetStatsModal,
        setShowResetStatsModal: c.setShowResetStatsModal,
        resettingStats: c.resettingStats,
        setResettingStats: c.setResettingStats,
        updateSetting: c.updateSetting,
        showToast,
      }),
    });
  }

  if (onLaunchOnboarding) entries.push(buildSetupWizardEntry(t, onLaunchOnboarding));
  return entries;
}

export const GeneralCategory: FC<GeneralCategoryProps> = (props) => (
  <>
    {buildGeneralEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
