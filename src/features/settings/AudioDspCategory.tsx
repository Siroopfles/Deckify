import { FC } from "react";
import type { StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import type { SettingsEntry } from "./settingsRegistry";
import {
  renderAudioDuckingSettingsCard,
  renderAudioSinksCard,
  renderDockAudioCard,
  renderEqualizerSettingsCard,
  useSettingsTabController,
} from "./settingsCards";

export interface AudioDspCategoryProps {
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}

export function buildAudioDspEntries({
  status,
  c,
  t,
  showToast,
  refreshStatus,
}: AudioDspCategoryProps): SettingsEntry[] {
  const ls = c.localSettings;
  const entries: SettingsEntry[] = [];

  if (isFeatureActive(c.effectiveFeatureStatuses, "equalizer")) {
    entries.push({
      id: "audio-equalizer",
      categoryId: "audio_dsp",
      title: "Equalizer (DSP)",
      keywords: "equalizer eq preset bass treble flat vocal electronic rock band fader dsp",
      node: renderEqualizerSettingsCard({
        localEqPreset: c.eq.localEqPreset,
        localBands: c.eq.localBands,
        liveGameOverride: c.liveGameOverride,
        onSelectPreset: (eq) => void c.eq.handleSelectPreset(eq),
        onBandChange: (idx, val) => void c.eq.handleBandChange(idx, val),
      }),
    });
  }

  if (c.audioSinks.length > 0) {
    entries.push({
      id: "audio-sinks",
      categoryId: "audio_dsp",
      title: "Audio Output Sinks",
      keywords: "audio output sink pipewire pulseaudio headphones speaker bluetooth device",
      node: renderAudioSinksCard({
        audioSinks: c.audioSinks,
        loadAudioSinks: c.loadAudioSinks,
        refreshStatus,
        showToast,
      }),
    });
  }

  if (isFeatureActive(c.effectiveFeatureStatuses, "dock")) {
    entries.push({
      id: "audio-dock",
      categoryId: "audio_dsp",
      title: "Dock Audio Routing",
      keywords: "dock hdmi tv sink switch audio routing external display",
      node: renderDockAudioCard({
        status,
        localSettings: ls,
        audioSinks: c.audioSinks,
        updateSetting: c.updateSetting,
        showToast,
        t,
      }),
    });
  }

  entries.push({
    id: "audio-ducking",
    categoryId: "audio_dsp",
    title: "Audio Ducking",
    keywords: "ducking auto duck volume lower game voice chat microphone",
    node: renderAudioDuckingSettingsCard({
      status,
      localSettings: ls,
      updateSetting: c.updateSetting,
      showToast,
      refreshStatus,
    }),
  });

  return entries;
}

export const AudioDspCategory: FC<AudioDspCategoryProps> = (props) => (
  <>
    {buildAudioDspEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
