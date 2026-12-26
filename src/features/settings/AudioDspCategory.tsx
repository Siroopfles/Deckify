import { FC, useState } from "react";
import type { StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { LatencyCalibrationModal } from "./LatencyCalibrationModal";
import type { SettingsEntry } from "./settingsRegistry";
import {
  renderAudioDuckingSettingsCard,
  renderAudioSinksCard,
  renderBluetoothProfilesCard,
  renderDockAudioCard,
  renderEqualizerSettingsCard,
  renderLatencyCalibrationCard,
  renderSmartDuckingCard,
  useSettingsTabController,
} from "./settingsCards";

export interface CalibrationTarget {
  sinkKey: string | null;
  targetLabel: string;
  initialOffsetMs: number;
}

export interface AudioDspCategoryProps {
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  onOpenCalibration?: (target: CalibrationTarget) => void;
}

function buildCoreAudioEntries({
  status,
  c,
  t,
  showToast,
  refreshStatus,
  effectiveOffsetMs,
  onOpenCalibration,
}: AudioDspCategoryProps & { effectiveOffsetMs: number }): SettingsEntry[] {
  const entries: SettingsEntry[] = [];
  if (isFeatureActive(c.effectiveFeatureStatuses, "equalizer")) {
    entries.push({
      id: "audio-equalizer",
      categoryId: "audio_dsp",
      title: "Equalizer (DSP)",
      keywords: "equalizer eq preset bass treble flat vocal electronic rock band fader dsp preamp tv soundbar",
      node: renderEqualizerSettingsCard({
        localEqPreset: c.eq.localEqPreset,
        localBands: c.eq.localBands,
        liveGameOverride: c.liveGameOverride,
        onSelectPreset: (eq) => void c.eq.handleSelectPreset(eq),
        onBandChange: (idx, val) => void c.eq.handleBandChange(idx, val),
        hasAcp5x: status?.has_acp5x,
        preampMode: c.eq.preampMode,
        preampDb: c.eq.preampDb,
        onPreampModeChange: (mode) => void c.eq.handlePreampModeChange(mode),
        onPreampDbChange: (db) => void c.eq.handlePreampDbChange(db),
        t,
      }),
    });
  }
  entries.push({
    id: "audio-bt-profiles",
    categoryId: "audio_dsp",
    title: t("audioDsp.btProfilesTitle"),
    keywords: "bluetooth bt profile headphone speaker mac volume preamp latency",
    node: renderBluetoothProfilesCard({
      profiles: c.btProfiles,
      audioSinks: c.audioSinks,
      onSaveCurrent: (sinkName, displayName) => c.handleSaveCurrentBtProfile(sinkName, displayName),
      onDelete: (prefix) => c.handleDeleteBtProfile(prefix),
      onCalibrateProfile: (profile) =>
        onOpenCalibration?.({
          sinkKey: profile.prefix,
          /* v8 ignore start -- defensive fallback when display_name is empty */
          targetLabel: profile.display_name || profile.prefix,
          /* v8 ignore stop -- end defensive fallback when display_name is empty */
          initialOffsetMs: profile.latency_offset_ms ?? effectiveOffsetMs,
        }),
      showToast,
      t,
    }),
  });
  if (c.audioSinks.length > 0) {
    entries.push({
      id: "audio-sinks",
      categoryId: "audio_dsp",
      title: "Audio Output Sinks",
      keywords: "audio output sink pipewire pulseaudio headphones speaker bluetooth device",
      node: renderAudioSinksCard({ audioSinks: c.audioSinks, loadAudioSinks: c.loadAudioSinks, refreshStatus, showToast }),
    });
  }
  return entries;
}

export function buildAudioDspEntries(props: AudioDspCategoryProps): SettingsEntry[] {
  const { status, c, t, showToast, refreshStatus, onOpenCalibration } = props;
  const ls = c.localSettings;
  const effectiveOffsetMs = Number(
    status?.effective_latency_offset_ms ??
      ls.audio_latency_offset_ms ??
      status?.settings?.audio_latency_offset_ms ??
      0,
  );
  const entries = buildCoreAudioEntries({ ...props, effectiveOffsetMs });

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
    node: renderAudioDuckingSettingsCard({ status, localSettings: ls, updateSetting: c.updateSetting, showToast, refreshStatus }),
  });

  entries.push({
    id: "audio-smart-ducking",
    categoryId: "audio_dsp",
    title: `${t("audioDsp.overlayAutoMuteTitle")} & ${t("audioDsp.cutsceneTitle")}`,
    keywords: "overlay auto mute cutscene pause duck dialogue threshold hold resume",
    node: renderSmartDuckingCard({ status, localSettings: ls, updateSetting: c.updateSetting, showToast, t }),
  });

  entries.push({
    id: "audio-latency-calibration",
    categoryId: "audio_dsp",
    title: t("audioDsp.latencyTitle"),
    keywords: "latency calibration sync lyrics beat offset delay bluetooth av",
    node: renderLatencyCalibrationCard({
      effectiveOffsetMs,
      onLaunch: () =>
        onOpenCalibration?.({
          sinkKey: null,
          targetLabel: t("audioDsp.latencyGlobalFallback"),
          initialOffsetMs: effectiveOffsetMs,
        }),
      t,
    }),
  });

  return entries;
}

export const AudioDspCategory: FC<AudioDspCategoryProps> = (props) => {
  const [calibrationTarget, setCalibrationTarget] = useState<CalibrationTarget | null>(null);
  const handleOpenCalibration = (target: CalibrationTarget) => {
    if (props.onOpenCalibration) {
      props.onOpenCalibration(target);
      return;
    }
    setCalibrationTarget(target);
  };
  const entries = buildAudioDspEntries({
    ...props,
    onOpenCalibration: handleOpenCalibration,
  });

  return (
    <>
      {entries.map((entry) => (
        <div key={entry.id}>{entry.node}</div>
      ))}
      {calibrationTarget && (
        <LatencyCalibrationModal
          isOpen
          sinkKey={calibrationTarget.sinkKey}
          targetLabel={calibrationTarget.targetLabel}
          initialOffsetMs={calibrationTarget.initialOffsetMs}
          onClose={() => setCalibrationTarget(null)}
          onSave={async (offsetMs) => {
            const sinkKey = calibrationTarget.sinkKey ?? "global";
            const res = await rpcClient.setSinkLatencyOffset(sinkKey, offsetMs);
            if (res && res.ok !== false) {
              /* v8 ignore start -- negative offset sign branch */
              props.showToast(`Latency offset saved (${offsetMs >= 0 ? "+" : ""}${offsetMs} ms)`);
              /* v8 ignore stop -- end negative offset sign branch */
              props.refreshStatus();
              if (calibrationTarget.sinkKey) {
                await props.c.loadBtProfiles();
              }
            } else {
              props.showToast("Failed to save latency offset");
            }
            setCalibrationTarget(null);
          }}
        />
      )}
    </>
  );
};
