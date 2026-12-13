import { FC } from "react";
import type { AudioBackend, StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import type { SettingsEntry } from "./settingsRegistry";
import {
  SettingsMap,
  firstDefined,
  getSettingMeta,
  readStrSetting,
  renderAudiophileFeaturesCard,
  renderMprisSettingsCard,
  renderPlaybackEngineCard,
  renderSleepTimerSettingsCard,
  useSettingsTabController,
} from "./settingsCards";

export interface PlaybackEngineCategoryProps {
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}

export function buildPlaybackEngineEntries({
  status,
  c,
  t,
  showToast,
  refreshStatus,
}: PlaybackEngineCategoryProps): SettingsEntry[] {
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  const audioBackend = readStrSetting(
    ls,
    rs,
    "audio_backend",
    String(getSettingMeta("audio.audio_backend")?.default ?? "librespot"),
  ) as AudioBackend;
  const audioQuality = readStrSetting(
    ls,
    rs,
    "audio_quality",
    String(getSettingMeta("audio.audio_quality")?.default ?? "320"),
  );

  const entries: SettingsEntry[] = [
    {
      id: "playback-engine",
      categoryId: "playback_engine",
      title: "Playback Engine",
      keywords: "engine backend librespot spotifyd spotify client bitrate quality 320 160 96",
      node: renderPlaybackEngineCard({
        audioBackend,
        audioQuality,
        officialClientStatus: c.officialClientStatus,
        checkOfficialClient: () => void c.checkOfficialClient(),
        showToast,
        refreshStatus,
        t,
      }),
    },
    {
      id: "playback-audiophile",
      categoryId: "playback_engine",
      title: "Audiophile & Playback Features",
      keywords: "crossfade normalisation normalization gapless pre-gain volume audiophile fade",
      node: renderAudiophileFeaturesCard({
        status,
        localSettings: ls,
        audioBackend,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
        t,
      }),
    },
    {
      id: "playback-mpris",
      categoryId: "playback_engine",
      title: "MPRIS / Media Controls",
      keywords: "mpris dbus media controls desktop steam os lock screen",
      node: renderMprisSettingsCard({
        status,
        localSettings: ls,
        mprisStatus: firstDefined([c.liveMprisStatus, status?.mpris_status], null),
        updateSetting: c.updateSetting,
        showToast,
        t,
      }),
    },
  ];

  if (isFeatureActive(c.effectiveFeatureStatuses, "sleep_timer")) {
    entries.push({
      id: "playback-sleep-timer",
      categoryId: "playback_engine",
      title: "Sleep Timer",
      keywords: "sleep timer fade out stop playback countdown minutes",
      node: renderSleepTimerSettingsCard({
        status,
        localSettings: ls,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
      }),
    });
  }

  return entries;
}

export const PlaybackEngineCategory: FC<PlaybackEngineCategoryProps> = (props) => (
  <>
    {buildPlaybackEngineEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
