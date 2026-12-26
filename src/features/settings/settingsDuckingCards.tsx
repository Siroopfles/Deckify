import { Focusable } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { StatusResponse } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import { renderMetaSlider } from "./settingsPlaybackCards";
import { SettingsMap, renderToggleRowBadge } from "./settingsSystemCards";

export function renderLatencyCalibrationCard({
  effectiveOffsetMs,
  onLaunch,
  t,
}: {
  effectiveOffsetMs: number;
  onLaunch: () => void;
  t?: ReturnType<typeof useTranslation>["t"];
}) {
  const tr = (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string) =>
    t ? t(key) : fallback;
  const clamped = Math.min(500, Math.max(-500, Math.round(effectiveOffsetMs || 0)));
  return (
    <div data-testid="latency-calibration-card" style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
      <div style={{ minWidth: 0, flex: "1 1 200px" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 4px 0" }}>
          {tr("audioDsp.latencyTitle", "A/V Latency Calibration")}
        </h3>
        <div style={{ fontSize: 12, opacity: 0.72 }}>
          {`${tr("audioDsp.latencyGlobalFallback", "Global Fallback")}: ${clamped >= 0 ? "+" : ""}${clamped} ms`}
        </div>
      </div>
      <DeckifyPillButton
        data-testid="latency-calibration-launch-btn"
        onClick={onLaunch}
        style={{ width: "auto", minWidth: "auto", minHeight: 40, padding: "8px 14px", fontSize: 12, fontWeight: 700 }}
      >
        {tr("audioDsp.latencyLaunchBtn", "Calibrate A/V Latency")}
      </DeckifyPillButton>
    </div>
  );
}

export function renderAudioDuckingSettingsCard({ status, localSettings, updateSetting, showToast, refreshStatus }: {
  status: StatusResponse | null;
  localSettings: SettingsMap;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const autoDucking = Boolean(status?.settings?.auto_ducking ?? true);
  const currentMode = status?.settings?.ducking_mode || "proportional";
  const voiceDucking = Boolean(status?.settings?.voice_ducking_enabled ?? true);
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>Smooth Audio Ducking Engine</h3>
      <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 12 }}>Fade music volume smoothly when games launch or during voice chat (Discord, Steam Voice).</p>
      {/* v8 ignore start -- toggle enable toast branch */}
      {renderToggleRowBadge({ active: autoDucking, label: "Game Audio Ducking", marginBottom: autoDucking ? 14 : 0, onClick: async () => { await rpcClient.setSetting("auto_ducking", !autoDucking); showToast(!autoDucking ? "Audio Ducking enabled" : "Audio Ducking disabled"); refreshStatus(); } })}
      {/* v8 ignore stop -- end toggle enable toast branch */}
      {autoDucking && (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.8, marginBottom: 6 }}>Attenuation Mode</div>
            <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
              {[{ mode: "proportional", label: "Proportional (-50%)" }, { mode: "fixed", label: "Fixed Level (25%)" }].map(({ mode, label }) => (
                <InteractiveRow key={mode} onClick={async () => { await rpcClient.setSetting("ducking_mode", mode); showToast(`Ducking mode: ${label}`); refreshStatus(); }} active={currentMode === mode} style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
                  {label}
                </InteractiveRow>
              ))}
            </Focusable>
            <div style={{ marginTop: 10 }}>
              {currentMode === "proportional"
                ? renderMetaSlider({ label: "Attenuation Percentage", metaKey: "audio.ducking_proportional_pct", fallback: [10, 90, 5, 50], localSettings: localSettings, remoteSettings: rs, settingKey: "ducking_proportional_pct", updateSetting: updateSetting })
                : renderMetaSlider({ label: "Fixed Target Volume (%)", metaKey: "audio.auto_ducking_volume", fallback: [0, 100, 5, 30], localSettings: localSettings, remoteSettings: rs, settingKey: "auto_ducking_volume", updateSetting: updateSetting })}
            </div>
          </div>
          {renderMetaSlider({ label: "Fade Down Speed (s)", metaKey: "audio.duck_fade_down_duration", fallback: [0.5, 3.0, 0.1, 1.0], tenths: true, localSettings: localSettings, remoteSettings: rs, settingKey: "duck_fade_down_duration", updateSetting: updateSetting })}
          {renderMetaSlider({ label: "Fade Up Speed (s)", metaKey: "audio.duck_fade_up_duration", fallback: [0.5, 3.0, 0.1, 1.5], tenths: true, localSettings: localSettings, remoteSettings: rs, settingKey: "duck_fade_up_duration", updateSetting: updateSetting })}
          {/* v8 ignore start -- toggle enable toast branch */}
          {renderToggleRowBadge({ active: voiceDucking, label: "Voice Chat Ducking (Discord / Steam Voice)", onClick: async () => { await rpcClient.setSetting("voice_ducking_enabled", !voiceDucking); showToast(!voiceDucking ? "Voice Chat Ducking enabled" : "Voice Chat Ducking disabled"); refreshStatus(); } })}
          {/* v8 ignore stop -- end toggle enable toast branch */}
          {voiceDucking && renderMetaSlider({ label: "Silence Hold Delay (s)", metaKey: "audio.voice_ducking_hold_delay", fallback: [0.5, 3.0, 0.1, 1.2], tenths: true, localSettings: localSettings, remoteSettings: rs, settingKey: "voice_ducking_hold_delay", updateSetting: updateSetting })}
        </div>
      )}
    </div>
  );
}
