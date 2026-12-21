import { CSSProperties, FC, useCallback, useRef } from "react";
import { Focusable, SliderField, ToggleField } from "@decky/ui";
import { DEFAULT_NOTIFICATION_CHANNELS, NOTIFICATION_EVENT_LABELS, setNotificationChannel, type NotificationChannel, type NotificationEventType } from "../../core/notifications";
import { rpcClient } from "../../core/rpcClient";
import { FaPlug, FaBluetooth, FaPalette, FaLeaf, FaTrashAlt, FaTv } from "react-icons/fa";
import { AccentThemeMode, AudioSinkInfo, ChordBindingsMap, EcoStatusInfo, FeatureStatus, MprisStatusInfo, OPTIONAL_FEATURE_LABELS, StatusResponse, TvAutoActivateMode, TvVisualizerStyle } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { ChordBindingsCard } from "./ChordBindingsCard";
import { ResetStatsConfirmModal } from "../stats/StatsTab";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import { ACCENT_THEME_OPTIONS, buildFullChordBindings, clampFromMeta, getSettingMeta } from "./settingsCardHelpers";

import { renderMetaSlider } from "./settingsPlaybackCards";
import { COMPACT_BTN_STYLE, SettingsMap, readBoolSetting, readStrSetting, renderToggleRowBadge } from "./settingsSystemCards";

interface TvSettingsCardProps {
  autoActivateMode: TvAutoActivateMode;
  visualizerEnabled: boolean;
  visualizerStyle: TvVisualizerStyle;
  burnInGuardEnabled: boolean;
  tvConnected: boolean;
  hardwareLabel?: string | null;
  onUpdateSetting: (key: string, value: unknown) => void;
}

export const TV_AUTO_ACTIVATE_OPTIONS: Array<{ id: TvAutoActivateMode; label: string; testId: string }> = [
  { id: "off", label: "Manual Only", testId: "tv-auto-off-btn" },
  { id: "on_open", label: "Auto on Docked Open", testId: "tv-auto-on-open-btn" },
  { id: "live_hotplug", label: "Live Dock Hotplug", testId: "tv-auto-hotplug-btn" },
];

export const TV_VISUALIZER_STYLE_OPTIONS: Array<{ id: TvVisualizerStyle; label: string; testId: string }> = [
  { id: "left_bars", label: "Left Bars", testId: "tv-style-left-bars-btn" },
  { id: "bottom_strip", label: "Bottom Strip", testId: "tv-style-bottom-strip-btn" },
  { id: "mirrored_bars", label: "Mirrored Bars", testId: "tv-style-mirrored-bars-btn" },
];

export function renderTvPillGroup({ title, options, activeId, disabled = false, onSelect }: {
  title: string;
  options: Array<{ id: string; label: string; testId: string }>;
  activeId: string;
  disabled?: boolean;
  onSelect: (id: string) => void;
}) {
  return (
  <div>
    <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>{title}</div>
    <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
      {options.map((opt) => (
        <DeckifyPillButton
          key={opt.id}
          data-testid={opt.testId}
          active={activeId === opt.id}
          disabled={disabled}
          onClick={() => onSelect(opt.id)}
          style={{ ...COMPACT_BTN_STYLE, padding: "6px 12px", borderRadius: 8, fontSize: 12, fontWeight: 700 }}
        >
          {opt.label}
        </DeckifyPillButton>
      ))}
    </Focusable>
  </div>
);
}

export const TvSettingsCard: FC<TvSettingsCardProps> = ({
  autoActivateMode,
  visualizerEnabled,
  visualizerStyle,
  burnInGuardEnabled,
  tvConnected,
  hardwareLabel,
  onUpdateSetting,
}) => {
  const { t } = useTranslation();
  return (
  <div
    data-testid="tv-settings-card"
    style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}
  >
    <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
        <FaTv /> TV Split-View &amp; Spectrum Visualizer
      </h3>
      <span
        style={{
          fontSize: 12, fontWeight: 700, padding: "4px 8px", borderRadius: 6, flexShrink: 0,
          background: tvConnected ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255,255,255,0.08)",
          border: tvConnected ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.45)" : "1px solid rgba(255,255,255,0.12)",
          color: tvConnected ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.7)",
        }}
      >
        {tvConnected ? (hardwareLabel || "TV / Dock Connected") : "Handheld / Internal"}
      </span>
    </div>
    <p style={{ fontSize: 14, opacity: 0.72, margin: "0 0 12px 0", lineHeight: 1.5 }}>
      Configure 10-foot living-room Split-View auto-activation, PipeWire 16-band spectrum visualizer, and OLED burn-in protection.
    </p>
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
      {renderTvPillGroup({ title: "TV Auto-Activation", options: TV_AUTO_ACTIVATE_OPTIONS, activeId: autoActivateMode, onSelect: (id) => onUpdateSetting("tv_auto_activate_mode", id) })}
      <ToggleField
        label={t("settings.enableSpectrumVisualizer")}
        description="Stream real-time PipeWire audio spectrum bars in TV Split-View."
        checked={visualizerEnabled}
        onChange={(v: boolean) => onUpdateSetting("tv_visualizer_enabled", v)}
      />
      {renderTvPillGroup({ title: "Visualizer Style", options: TV_VISUALIZER_STYLE_OPTIONS, activeId: visualizerStyle, disabled: !visualizerEnabled, onSelect: (id) => onUpdateSetting("tv_visualizer_style", id) })}
      <ToggleField
        label="Ambient / Burn-in Guard"
        description="Slightly dims static UI chrome after 5 minutes of no controller input to protect OLED panels."
        checked={burnInGuardEnabled}
        onChange={(v: boolean) => onUpdateSetting("tv_burnin_guard_enabled", v)}
      />
    </Focusable>
  </div>
  );
};

export function getMprisBadgeInfo(enabled: boolean, mprisStatus: MprisStatusInfo | null): { label: string; style: CSSProperties } {
  if (!enabled) return { label: "Disabled", style: { opacity: 0.6 } };
  if (mprisStatus?.bus_registered && mprisStatus?.proxy_running) return { label: "Active (Bluetooth Ready)", style: { color: "var(--deckify-accent, #1DB954)" } };
  return { label: "D-Bus Active (mpris-proxy unavailable)", style: { opacity: 0.8 } };
}

export function renderMprisSettingsCard({ t, status, localSettings, mprisStatus, updateSetting, showToast }: {
  t: ReturnType<typeof useTranslation>["t"];
  status: StatusResponse | null;
  localSettings: SettingsMap;
  mprisStatus: MprisStatusInfo | null;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const mprisEnabled = readBoolSetting(localSettings, rs, "mpris_enabled", true);
  const badge = getMprisBadgeInfo(mprisEnabled, mprisStatus);
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
          <FaBluetooth /> {t("settings.mprisControls")}
        </h3>
        <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...badge.style }}>{badge.label}</span>
      </div>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <ToggleField label={t("settings.enableMpris")} description="Register org.mpris.MediaPlayer2.deckify on the user session D-Bus for Bluetooth headsets, earbuds, and system media keys." checked={mprisEnabled} onChange={(v: boolean) => { void updateSetting("mpris_enabled", v); showToast(v ? "MPRIS2 media controls enabled" : "MPRIS2 media controls disabled"); }} />
        {mprisEnabled && (
          <ToggleField label={t("settings.autoStartMprisProxy")} description="Automatically run BlueZ mpris-proxy in SteamOS GamepadUI so Bluetooth AVRCP headset buttons work out of the box." checked={readBoolSetting(localSettings, rs, "mpris_auto_proxy", true)} onChange={(v: boolean) => { void updateSetting("mpris_auto_proxy", v); showToast(v ? "Auto mpris-proxy enabled" : "Auto mpris-proxy disabled"); }} />
        )}
      </Focusable>
    </div>
  );
};

export function getDockBadgeInfo(enabled: boolean, dockStatus: StatusResponse["dock_status"]): { label: string; style: CSSProperties } {
  if (!enabled) return { label: "Disabled", style: { opacity: 0.6 } };
  if (dockStatus?.status === "docked") {
    return { label: `Docked: ${dockStatus.active_sink_label || dockStatus.active_sink || "External"}`, style: { color: "var(--deckify-accent, #1DB954)" } };
  }
  if (dockStatus?.status === "bluetooth_held") return { label: "Bluetooth Held", style: { opacity: 0.8 } };
  if (dockStatus?.status === "manual_override") return { label: "Manual Override", style: { opacity: 0.8 } };
  return { label: "Monitoring", style: { opacity: 0.7 } };
}

export function renderDockTargetSinkList({ audioSinks, dockTargetSink, onSelect }: {
  audioSinks: AudioSinkInfo[];
  dockTargetSink: string;
  onSelect: (sink: string, label: string) => void;
}) {
  return (
  <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
    <InteractiveRow onClick={() => onSelect("auto", "Auto (USB-DAC / HDMI)")} active={dockTargetSink === "auto"} style={{ justifyContent: "space-between", gap: 8 }}>
      <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>Auto (USB-DAC / HDMI)</span>
      <span style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
        <span style={{ fontSize: 12, opacity: 0.6 }}>USB-DAC &gt; HDMI</span>
        {dockTargetSink === "auto" && <span style={{ fontSize: 12, color: "var(--deckify-accent, #1DB954)", fontWeight: 700 }}>Active</span>}
      </span>
    </InteractiveRow>
    {audioSinks.map((s) => (
      <InteractiveRow key={s.name} onClick={() => onSelect(s.name, s.description || s.name)} active={dockTargetSink === s.name} style={{ justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{s.description || s.name}</span>
        {dockTargetSink === s.name && <span style={{ fontSize: 12, color: "var(--deckify-accent, #1DB954)", fontWeight: 700, flexShrink: 0 }}>Active</span>}
      </InteractiveRow>
    ))}
  </Focusable>
);
}

export function renderDockAudioCard({ t, status, localSettings, audioSinks, updateSetting, showToast }: {
  t: ReturnType<typeof useTranslation>["t"];
  status: StatusResponse | null;
  localSettings: SettingsMap;
  audioSinks: AudioSinkInfo[];
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const dockAutoSwitchEnabled = readBoolSetting(localSettings, rs, "dock_auto_switch_enabled", false);
  const dockTargetSink = readStrSetting(localSettings, rs, "dock_target_sink", "auto");
  const hasExternalDockSink = audioSinks.some(
    (s) => s.name.startsWith("alsa_output.usb-") || s.name.includes(".usb-") || (s.name.startsWith("alsa_output.pci-") && s.name.toLowerCase().includes("hdmi")),
  );
  const badge = getDockBadgeInfo(dockAutoSwitchEnabled, status?.dock_status);
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
          <FaPlug /> {t("settings.dockAudio")}
        </h3>
        <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...badge.style }}>{badge.label}</span>
      </div>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 16 }}>
        <ToggleField label={t("settings.autoSwitchDock")} description="Automatically route Deckify to a USB-DAC or HDMI sink on startup and hotplug (with Bit-Perfect Clock)." checked={dockAutoSwitchEnabled} onChange={(v: boolean) => { void updateSetting("dock_auto_switch_enabled", v); showToast(v ? "Docked audio-switching enabled" : "Docked audio-switching disabled"); }} />
        <ToggleField label={t("settings.respectBt")} description="Keep audio on active Bluetooth headphones when docking; switches to dock if Bluetooth disconnects." checked={readBoolSetting(localSettings, rs, "dock_respect_bluetooth", true)} onChange={(v: boolean) => void updateSetting("dock_respect_bluetooth", v)} />
        <ToggleField label={t("settings.pauseUndock")} description="Pause Spotify playback automatically when the designated dock or DAC is disconnected." checked={readBoolSetting(localSettings, rs, "dock_pause_on_undock", false)} onChange={(v: boolean) => void updateSetting("dock_pause_on_undock", v)} />
        <ToggleField label={t("settings.autoPauseAudioDisconnect")} description={getSettingMeta("audio.auto_pause_on_sink_loss")?.description || "Pause playback automatically when Bluetooth, HDMI, or USB audio output disconnects"} checked={readBoolSetting(localSettings, rs, "auto_pause_on_sink_loss", Boolean(getSettingMeta("audio.auto_pause_on_sink_loss")?.default ?? true))} onChange={(v: boolean) => void updateSetting("auto_pause_on_sink_loss", v)} />
        <ToggleField label={t("settings.dockToasts")} description="Show a brief notification when Deckify switches audio sinks on dock or undock." checked={readBoolSetting(localSettings, rs, "dock_toast_enabled", true)} onChange={(v: boolean) => void updateSetting("dock_toast_enabled", v)} />
      </Focusable>
      <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.8, marginBottom: 8 }}>Target Dock / DAC Sink</div>
      {renderDockTargetSinkList({ audioSinks: audioSinks, dockTargetSink: dockTargetSink, onSelect: (sink, label) => { void updateSetting("dock_target_sink", sink); showToast(`Dock target: ${label}`); } })}
      {!hasExternalDockSink && (
        <div style={{ marginTop: 8, opacity: 0.7 }}>
          <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>No External Dock / DAC Sinks Detected</div>
          <div style={{ fontSize: 14, lineHeight: 1.5 }}>Connect a USB-DAC or HDMI dock/display to route Deckify automatically, or keep Auto (USB-DAC / HDMI) selected for hotplug detection.</div>
        </div>
      )}
    </div>
  );
};

export function renderOverlayHudSettingsCard({ status, localSettings, updateSetting, showToast, refreshStatus }: {
  status: StatusResponse | null;
  localSettings: SettingsMap;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const overlayEnabled = Boolean(status?.settings?.overlay_enabled);
  const autoHideSec = status?.settings?.overlay_autohide_duration_s ?? 6;
  const lyricsEnabled = readBoolSetting(localSettings, rs, "overlay_lyrics_enabled", false);
  const romanizeEnabled = readBoolSetting(localSettings, rs, "romanize_lyrics_enabled", false);
  const romanizeOverlay = readBoolSetting(localSettings, rs, "romanize_overlay_enabled", false);
  const curStyle = readStrSetting(localSettings, rs, "romanize_display_style", "dual");
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>In-Game Mini Overlay (HUD)</h3>
      <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>Display a compact Now Playing overlay badge while gaming.</p>
      {renderToggleRowBadge({ active: overlayEnabled, label: "Mini Overlay HUD", marginBottom: overlayEnabled ? 10 : 0, onClick: async () => { await rpcClient.setSetting("overlay_enabled", !overlayEnabled); showToast(!overlayEnabled ? "Overlay HUD enabled" : "Overlay HUD disabled"); refreshStatus(); } })}
      {overlayEnabled && (
        <>
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, marginTop: 8 }}>
            {["top-left", "top-right", "bottom-left", "bottom-right"].map((pos) => (
              <InteractiveRow key={pos} onClick={async () => { await rpcClient.setSetting("overlay_position", pos); showToast(`Overlay position: ${pos}`); refreshStatus(); }} active={(status?.settings?.overlay_position || "top-right") === pos} style={{ flex: 1, justifyContent: "center", fontSize: 11, fontWeight: 700, textTransform: "capitalize", padding: "6px" }}>
                {pos.replace("-", " ")}
              </InteractiveRow>
            ))}
          </Focusable>
          {renderToggleRowBadge({ active: Boolean(status?.settings?.overlay_autohide), label: `Auto-Hide Overlay (${autoHideSec}s)`, marginTop: 10, onClick: async () => { const cur = Boolean(status?.settings?.overlay_autohide); await rpcClient.setSetting("overlay_autohide", !cur); showToast(!cur ? `Auto-hide enabled (${autoHideSec}s)` : "Auto-hide disabled (Permanent)"); refreshStatus(); } })}
          {renderToggleRowBadge({ active: Boolean(status?.settings?.overlay_show_progress), label: "Show Progress Bar (2px)", marginTop: 8, onClick: async () => { const cur = Boolean(status?.settings?.overlay_show_progress); await rpcClient.setSetting("overlay_show_progress", !cur); showToast(!cur ? "Progress line enabled" : "Progress line disabled"); refreshStatus(); } })}
          {renderToggleRowBadge({ active: lyricsEnabled, label: "Overlay Lyrics", marginTop: 8, marginBottom: 8, onClick: async () => { showToast(!lyricsEnabled ? "Overlay lyrics enabled" : "Overlay lyrics disabled"); await updateSetting("overlay_lyrics_enabled", !lyricsEnabled); } })}
          {renderMetaSlider({ label: "Auto-Hide Duration (Seconds)", metaKey: "overlay.overlay_autohide_duration_s", fallback: [3, 15, 1, 6], localSettings: localSettings, remoteSettings: rs, settingKey: "overlay_autohide_duration_s", updateSetting: updateSetting })}
          {renderMetaSlider({ label: "Lyrics Latency Offset (ms)", metaKey: "overlay.overlay_lyrics_offset_ms", fallback: [-2000, 2000, 50, 0], localSettings: localSettings, remoteSettings: rs, settingKey: "overlay_lyrics_offset_ms", updateSetting: updateSetting })}
        </>
      )}
      {renderToggleRowBadge({ active: romanizeEnabled, label: "Romanize CJK Lyrics", description: "Display Romaji (Japanese), Revised Romanization (Korean), or Pinyin (Chinese) beneath CJK lyrics.", minHeight: 44, marginTop: 8, marginBottom: 4, onClick: async () => { showToast(!romanizeEnabled ? "CJK lyric romanization enabled" : "CJK lyric romanization disabled"); await updateSetting("romanize_lyrics_enabled", !romanizeEnabled); } })}
      <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.75, marginTop: 8, marginBottom: 6 }}>Romanization Display</div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, marginBottom: 8 }}>
        {([{ id: "dual", label: "Dual-Line" }, { id: "romanized_only", label: "Romanized Only" }] as const).map((opt) => (
          <InteractiveRow key={opt.id} active={curStyle === opt.id} onClick={() => void updateSetting("romanize_display_style", opt.id)} style={{ minHeight: 36, padding: "8px 12px", fontSize: 12, fontWeight: 700, borderRadius: 12, color: curStyle === opt.id ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.85)", background: curStyle === opt.id ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "rgba(255,255,255,0.08)" }}>
            {opt.label}
          </InteractiveRow>
        ))}
      </Focusable>
      {renderToggleRowBadge({ active: romanizeOverlay, label: "Romanize In-Game Overlay", description: "Show romanized lyrics inside the compact in-game HUD overlay.", minHeight: 44, marginBottom: 8, onClick: async () => { showToast(!romanizeOverlay ? "Overlay romanization enabled" : "Overlay romanization disabled"); await updateSetting("romanize_overlay_enabled", !romanizeOverlay); } })}
      <DeckifyPillButton
        onClick={async () => {
          try {
            const res = await rpcClient.clearLyricsCache();
            showToast(res.ok ? "Lyrics cache cleared." : "Failed to clear lyrics cache — check filesystem permissions.");
          } catch {
            showToast("Failed to clear lyrics cache — check filesystem permissions.");
          }
        }}
        style={{ width: "auto", minWidth: "auto", minHeight: 44, marginTop: 4, padding: "8px 14px", display: "inline-flex", alignItems: "center", gap: 8 }}
      >
        <FaTrashAlt size={12} />
        Clear Lyrics Cache
      </DeckifyPillButton>
    </div>
  );
};

const NOTIFICATION_CHANNEL_OPTIONS: Array<{ value: NotificationChannel; label: string }> = [
  { value: "silent_banner", label: "Banner" },
  { value: "toast", label: "Toast" },
  { value: "off", label: "Off" },
];

function renderNotificationChannelRow(
  eventType: NotificationEventType,
  rawPrefs: Partial<Record<NotificationEventType, NotificationChannel>> | undefined,
  showToast: (msg: string) => void,
  refreshStatus: () => void,
) {
  const activeChannel: NotificationChannel = rawPrefs?.[eventType] ?? DEFAULT_NOTIFICATION_CHANNELS[eventType];
  return (
    <div key={eventType} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
      <span style={{ fontSize: 11, opacity: 0.9, flex: 1 }}>{NOTIFICATION_EVENT_LABELS[eventType]}</span>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 4 }}>
        {NOTIFICATION_CHANNEL_OPTIONS.map((opt) => (
          <InteractiveRow
            key={opt.value}
            active={activeChannel === opt.value}
            onClick={async () => {
              const nextPrefs = { ...(rawPrefs ?? {}), [eventType]: opt.value };
              try {
                const res = await rpcClient.setSetting("notification_channels", nextPrefs);
                if (res && res.ok === false) {
                  showToast("Failed to save notification channel — please try again.");
                  return;
                }
                setNotificationChannel(eventType, opt.value);
                showToast(`${NOTIFICATION_EVENT_LABELS[eventType]}: ${opt.label}`);
                refreshStatus();
              } catch {
                showToast("Failed to save notification channel — please try again.");
              }
            }}
            style={{ fontSize: 10, fontWeight: 700, padding: "4px 8px" }}
          >
            {opt.label}
          </InteractiveRow>
        ))}
      </Focusable>
    </div>
  );
}

export function renderNotificationsChordsCard({ t, status, localSettings, chordsActive, currentChordBindings, handleSaveChordBindings, updateSetting, showToast, refreshStatus }: {
  t: ReturnType<typeof useTranslation>["t"];
  status: StatusResponse | null;
  localSettings: SettingsMap;
  chordsActive: boolean;
  currentChordBindings: ChordBindingsMap;
  handleSaveChordBindings: (next: ChordBindingsMap) => Promise<boolean>;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const toastEnabled = Boolean(status?.settings?.toast_enabled ?? true);
  const soundEnabled = Boolean(status?.settings?.toast_sound_enabled ?? false);
  const chordsEnabled = Boolean(status?.settings?.gamepad_chords_enabled ?? true);
  const corner = readStrSetting(localSettings, rs, "silent_banner_position", "top-right");
  const rawPrefs = (localSettings.notification_channels ?? rs?.notification_channels) as Partial<Record<NotificationEventType, NotificationChannel>> | undefined;
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>Notifications &amp; Controller Shortcuts</h3>
      {renderToggleRowBadge({ active: toastEnabled, label: "Track Change Notifications", description: "Shows a brief Steam toast whenever the song changes", marginBottom: 8, onClick: async () => { await rpcClient.setSetting("toast_enabled", !toastEnabled); showToast(!toastEnabled ? "Track change toasts enabled" : "Track change toasts disabled"); refreshStatus(); } })}
      {renderToggleRowBadge({ active: soundEnabled, label: "Notification Sound", description: "Play subtle notification chime on track change (scales with Deckify volume)", marginBottom: 8, onClick: async () => { await rpcClient.setSetting("toast_sound_enabled", !soundEnabled); showToast(!soundEnabled ? "Notification sound enabled" : "Notification sound muted"); refreshStatus(); } })}
      <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.85, marginTop: 4 }}>Notification / Banner Corner</div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, marginTop: 6, marginBottom: 10 }}>
        {["top-left", "top-right", "bottom-left", "bottom-right"].map((pos) => (
          <InteractiveRow key={pos} onClick={async () => { await updateSetting("silent_banner_position", pos); showToast(`Notification corner: ${pos}`); }} active={corner === pos} style={{ flex: 1, justifyContent: "center", fontSize: 11, fontWeight: 700, textTransform: "capitalize", padding: "6px" }}>
            {pos.replace("-", " ")}
          </InteractiveRow>
        ))}
      </Focusable>
      <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.85, marginTop: 4, marginBottom: 4 }}>Notification Channels (One Channel Per Event)</div>
      <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 10 }}>
        {(Object.keys(DEFAULT_NOTIFICATION_CHANNELS) as NotificationEventType[]).map((eventType) =>
          renderNotificationChannelRow(eventType, rawPrefs, showToast, refreshStatus),
        )}
      </div>
      {renderToggleRowBadge({ active: chordsEnabled, label: "Gamepad Quick Chords", description: "Hold STEAM or (...) + D-Pad: Left/Right (Skip), Up/Down (Volume), A (Play/Pause)", onClick: async () => { await rpcClient.setSetting("gamepad_chords_enabled", !chordsEnabled); showToast(!chordsEnabled ? "Gamepad chords enabled" : "Gamepad chords disabled"); refreshStatus(); } })}
      {chordsActive && (
        <>
          <ToggleField label={t("settings.desktopChordsOptIn")} description={t("settings.desktopChordsOptInDesc")} checked={readBoolSetting(localSettings, rs, "desktop_chords_opt_in", false)} onChange={(val: boolean) => void updateSetting("desktop_chords_opt_in", val)} />
          <ChordBindingsCard
            silentBannerEnabled={readBoolSetting(localSettings, rs, "silent_banner_enabled", true)}
            chordsEnabled={readBoolSetting(localSettings, rs, "gamepad_chords_enabled", true)}
            bindings={currentChordBindings}
            onToggleSilentBanner={async (val: boolean) => { showToast(val ? "Silent HUD banner enabled" : "Silent HUD banner disabled"); await updateSetting("silent_banner_enabled", val); }}
            onSaveBindings={handleSaveChordBindings}
          />
        </>
      )}
    </div>
  );
};

export function renderStatsSettingsCard(props: {
  status: StatusResponse | null;
  localSettings: SettingsMap;
  showResetStatsModal: boolean;
  setShowResetStatsModal: (v: boolean) => void;
  resettingStats: boolean;
  setResettingStats: (v: boolean) => void;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
}) {
  const { status, localSettings, showResetStatsModal, setShowResetStatsModal, resettingStats, setResettingStats, updateSetting, showToast } = props;
  const rs = status?.settings as SettingsMap | undefined;
  return (
    <>
      <div style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 6px 0" }}>Deck Wrapped Listening Stats</h3>
        <ToggleField label="Track Deck Wrapped Listening Stats" description="Record local listening time and game pairings on this device. Pausing keeps existing stats until you choose Reset Stats." checked={readBoolSetting(localSettings, rs, "stats_tracking_enabled", true)} onChange={async (val: boolean) => { showToast(val ? "Deck Wrapped tracking enabled" : "Deck Wrapped tracking paused"); await updateSetting("stats_tracking_enabled", val); }} />
        <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
          <DeckifyPillButton data-testid="open-reset-stats-btn" onClick={() => setShowResetStatsModal(true)} style={{ padding: "8px 16px", fontSize: 12, background: "rgba(255, 85, 85, 0.2)", color: "#FF5555", border: "1px solid rgba(255, 85, 85, 0.5)" }}>
            <FaTrashAlt size={11} />
            <span>Reset Stats</span>
          </DeckifyPillButton>
        </div>
      </div>
      {showResetStatsModal && (
        <ResetStatsConfirmModal
          isBusy={resettingStats}
          onCancel={() => setShowResetStatsModal(false)}
          onConfirm={async () => {
            setResettingStats(true);
            try {
              const res = await rpcClient.resetListeningStats();
              if (res?.ok) { setShowResetStatsModal(false); showToast("Listening stats reset"); }
              else showToast(res?.error || "Failed to reset listening stats");
            } catch {
              showToast("Failed to reset listening stats");
            }
            setResettingStats(false);
          }}
        />
      )}
    </>
  );
};

export function renderControllerNavCard({ status, localSettings, updateSetting, showToast }: {
  status: StatusResponse | null;
  localSettings: SettingsMap;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>Controller &amp; Trigger Navigation</h3>
      <ToggleField label="L2/R2 Trigger Navigation" description="Use L2/R2 triggers to seek in Now Playing/Lyrics and jump pages in lists" checked={readBoolSetting(localSettings, rs, "trigger_nav_enabled", true)} onChange={async (val: boolean) => { showToast(val ? "L2/R2 trigger navigation enabled" : "L2/R2 trigger navigation disabled"); await updateSetting("trigger_nav_enabled", val); }} />
      <ToggleField label="Controller Hint Bar" description="Show context-aware controller button hints in the modal footer" checked={readBoolSetting(localSettings, rs, "show_controller_hints", true)} onChange={async (val: boolean) => { await updateSetting("show_controller_hints", val); }} />
      {renderMetaSlider({ label: "Seek Step (Seconds)", metaKey: "chords.trigger_seek_seconds", fallback: [5, 60, 5, 10], localSettings: localSettings, remoteSettings: rs, settingKey: "trigger_seek_seconds", updateSetting: updateSetting })}
      {renderMetaSlider({ label: "Library Page Jump (Items)", metaKey: "chords.trigger_page_size", fallback: [5, 50, 5, 15], localSettings: localSettings, remoteSettings: rs, settingKey: "trigger_page_size", updateSetting: updateSetting })}
    </div>
  );
};

export function renderModulesAdvancedCard({ featureStatuses, onToggleFeature }: {
  featureStatuses: FeatureStatus[];
  onToggleFeature: (featureId: string, enabled: boolean) => void;
}) {
  return (
  <div data-testid="modules-advanced-card" style={{ marginBottom: 24, padding: "16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
    <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 8px 0" }}>Modules / Advanced</h3>
    {featureStatuses.length === 0 ? (
      <div data-testid="modules-empty-state" style={{ padding: "8px 0" }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>No Optional Modules Registered</div>
        <div style={{ fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>FeatureRegistry did not report any optional modules. Restart Decky Loader or check plugin logs if this persists.</div>
      </div>
    ) : (
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {featureStatuses.map((entry) => {
          const label = entry.label || OPTIONAL_FEATURE_LABELS[entry.feature_id] || entry.feature_id;
          const desc = entry.quarantined
            ? `Module Quarantined: ${label} encountered an error and was disabled for this session. Core playback is unaffected. Toggle off and on to retry.`
            : entry.running ? "Running" : entry.enabled ? "Enabled (Standby)" : "Disabled";
          return (
            <div key={entry.feature_id} data-testid={`module-row-${entry.feature_id}`}>
              <ToggleField label={label} description={desc} checked={Boolean(entry.enabled)} onChange={(val: boolean) => onToggleFeature(entry.feature_id, val)} />
              {entry.quarantined && (
                <div data-testid={`module-quarantine-${entry.feature_id}`} style={{ display: "flex", flexDirection: "column", gap: 4, marginTop: 4, marginBottom: 8, paddingLeft: 4 }}>
                  <span style={{ alignSelf: "flex-start", fontSize: 12, fontWeight: 700, color: "#FF5555", background: "rgba(255, 85, 85, 0.2)", border: "1px solid rgba(255, 85, 85, 0.5)", padding: "4px 8px", borderRadius: 999 }}>
                    Quarantined (Session)
                  </span>
                  {entry.last_error && <div style={{ fontSize: 12, color: "#FF5555", opacity: 0.9, lineHeight: 1.4 }}>{entry.last_error}</div>}
                </div>
              )}
            </div>
          );
        })}
      </div>
    )}
  </div>
);
}

export function renderSteamMenuPositionCard(props: {
  steamMenuPos: number;
  setSteamMenuPos: (pos: number) => void;
  showToast: (msg: string) => void;
}) {
  const { steamMenuPos, setSteamMenuPos, showToast } = props;
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>Steam Main Menu Position</h3>
      <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>Customize where Deckify appears in the Steam Side Menu (1 = top, 9 = bottom).</p>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6 }}>
        {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((pos) => (
          <InteractiveRow
            key={pos}
            onClick={() => {
              setSteamMenuPos(pos);
              try {
                localStorage.setItem("DECKIFY_MENU_POSITION", String(pos));
              } catch (err) {
                console.debug("[SettingsTab] Failed to persist menu position:", err);
              }
              showToast(`Menu position set to #${pos}`);
            }}
            active={steamMenuPos === pos}
            style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}
          >
            {pos}
          </InteractiveRow>
        ))}
      </Focusable>
    </div>
  );
};

export function useChordBindingsSave(opts: {
  localSettings: SettingsMap;
  status: StatusResponse | null;
  setLocalSettings: React.Dispatch<React.SetStateAction<SettingsMap>>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  const { localSettings, status, setLocalSettings, refreshStatus, showToast } = opts;
  const currentChordBindings = (localSettings.gamepad_chord_bindings ??
    status?.settings?.gamepad_chord_bindings ??
    DEFAULT_CHORD_BINDINGS) as ChordBindingsMap;
  const ref = useRef<ChordBindingsMap>(currentChordBindings);
  ref.current = currentChordBindings;
  const handleSaveChordBindings = useCallback(async (next: ChordBindingsMap): Promise<boolean> => {
    const prevBindings = ref.current;
    const fullNext = buildFullChordBindings(next, prevBindings);
    setLocalSettings((prev) => ({ ...prev, gamepad_chord_bindings: fullNext }));
    try {
      const res = await rpcClient.setSetting("gamepad_chord_bindings", fullNext);
      if (!res?.ok) { setLocalSettings((prev) => ({ ...prev, gamepad_chord_bindings: prevBindings })); showToast("Failed to save chord bindings — try again."); return false; }
      refreshStatus();
      return true;
    } catch { setLocalSettings((prev) => ({ ...prev, gamepad_chord_bindings: prevBindings })); showToast("Failed to save chord bindings — try again."); return false; }
  }, [refreshStatus, setLocalSettings, showToast]);
  return { currentChordBindings, handleSaveChordBindings };
}

export function renderAccentThemeCard(
  accentTheme: AccentThemeMode,
  onSelectTheme: (mode: AccentThemeMode) => void
) {
  return (
    <div style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: "0 0 6px 0" }}>
        <FaPalette /> Accent Theme
      </h3>
      <p style={{ fontSize: 14, opacity: 0.72, margin: "0 0 12px 0", lineHeight: 1.5 }}>
        Customize the accent color for focus halos, buttons, progress bars, and ambient glow across the modal and HUD.
      </p>
      <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {ACCENT_THEME_OPTIONS.map((opt) => {
          const selected = accentTheme === opt.id;
          return (
            <InteractiveRow
              key={opt.id}
              active={selected}
              onClick={() => onSelectTheme(opt.id)}
              style={{
                width: "auto",
                minHeight: 44,
                padding: "8px 14px",
                borderRadius: 8,
                fontSize: 12,
                fontWeight: 700,
                display: "inline-flex",
                alignItems: "center",
                gap: 8,
                color: selected ? "var(--deckify-accent, #1DB954)" : "#fff",
              }}
            >
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: "50%",
                  background: opt.dotColor,
                  flexShrink: 0,
                }}
              />
              <span>{opt.label}</span>
            </InteractiveRow>
          );
        })}
      </Focusable>
      {accentTheme === "dynamic_album" && (
        <p style={{ fontSize: 12, opacity: 0.7, margin: "8px 0 0 0", lineHeight: 1.4 }}>
          Adapts to the active track&apos;s album art (WCAG luminance clamped for readability; falls back to Spotify Green when idle or grayscale).
        </p>
      )}
    </div>
  );
}

export function getEcoBadgeInfo(ecoStatus: EcoStatusInfo | null): {
  label: string;
  background: string;
  border: string;
  color: string;
} {
  if (ecoStatus?.engine_sleeping || ecoStatus?.status === "engine_sleeping") {
    return {
      label: "Engine Sleeping",
      background: "rgba(255, 193, 7, 0.16)",
      border: "1px solid rgba(255, 193, 7, 0.45)",
      color: "#FFD54F",
    };
  }
  if (ecoStatus?.status === "on_battery_active" || (ecoStatus?.enabled && ecoStatus?.on_battery && !ecoStatus?.is_docked)) {
    return {
      label: "On Battery — Active",
      background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
      border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.45)",
      color: "var(--deckify-accent, #1DB954)",
    };
  }
  return {
    label: "Bypassed (AC / Docked / Desktop)",
    background: "rgba(255, 255, 255, 0.08)",
    border: "1px solid rgba(255, 255, 255, 0.16)",
    color: "rgba(255, 255, 255, 0.72)",
  };
}

interface EcoModeCardProps {
  ecoStatus: EcoStatusInfo | null;
  ecoEnabled: boolean;
  timeoutMinutes: number;
  sleepSpotifyClient: boolean;
  onUpdateSetting: (key: string, value: unknown) => void;
}

export const EcoModeCard: FC<EcoModeCardProps> = (props) => {
  const { t } = useTranslation();
  return renderEcoModeCard({ ...props, t });
};

export function renderEcoModeCard({
  ecoStatus,
  ecoEnabled,
  timeoutMinutes,
  sleepSpotifyClient,
  onUpdateSetting,
  t,
}: EcoModeCardProps & { t: ReturnType<typeof useTranslation>["t"] }) {
  const badge = getEcoBadgeInfo(ecoStatus);
  return (
    <div style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
          <FaLeaf /> {t("settings.ecoMode")}
        </h3>
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            padding: "4px 8px",
            borderRadius: 6,
            background: badge.background,
            border: badge.border,
            color: badge.color,
            flexShrink: 0,
          }}
        >
          {badge.label}
        </span>
      </div>
      <p style={{ fontSize: 14, opacity: 0.72, margin: "0 0 10px 0", lineHeight: 1.5 }}>
        Conserve battery during handheld gameplay by suspending background animations and sleeping idle paused engines.
      </p>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <ToggleField
          label={t("settings.enableEcoMode")}
          description="Suspend non-essential animations during gameplay on battery and sleep idle paused engines."
          checked={ecoEnabled}
          onChange={(v: boolean) => onUpdateSetting("eco_mode_enabled", v)}
        />
        <SliderField
          label={t("settings.inactivitySleep")}
          description="Put the paused engine to sleep after this duration on battery."
          min={getSettingMeta("features.eco_timeout_minutes")?.min ?? 5}
          max={getSettingMeta("features.eco_timeout_minutes")?.max ?? 30}
          step={getSettingMeta("features.eco_timeout_minutes")?.step ?? 5}
          showValue
          valueSuffix=" min"
          value={timeoutMinutes}
          disabled={!ecoEnabled}
          onChange={(v: number) =>
            onUpdateSetting("eco_timeout_minutes", clampFromMeta("features.eco_timeout_minutes", v, false))
          }
        />
        <ToggleField
          label={t("settings.sleepOfficialClient")}
          description="Also allow Eco-Mode to sleep the Official Spotify Client (by default only Deckify-managed librespot/spotifyd sleeps)."
          checked={sleepSpotifyClient}
          disabled={!ecoEnabled}
          onChange={(v: boolean) => onUpdateSetting("eco_sleep_spotify_client", v)}
        />
      </Focusable>
    </div>
  );
}
