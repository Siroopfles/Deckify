import { CSSProperties, FC, RefObject, useState, useEffect, useCallback, useRef } from "react";
import { DialogButton, DropdownItem, Focusable, SliderField, TextField, ToggleField } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import {
  DEFAULT_NOTIFICATION_CHANNELS,
  NOTIFICATION_EVENT_LABELS,
  setNotificationChannel,
  type NotificationChannel,
  type NotificationEventType,
} from "../../core/notifications";
import { rpcClient } from "../../core/rpcClient";
import { nowMs } from "../../core/time";
import { FaSlidersH, FaClock, FaPowerOff, FaPlug, FaBluetooth, FaPalette, FaLeaf, FaTrashAlt, FaWifi, FaHdd, FaTv } from "react-icons/fa";
import {
  AccentThemeMode,
  ActiveGameOverrideInfo,
  AudioBackend,
  AudioSinkInfo,
  BluetoothAudioProfile,
  ChordBindingsMap,
  EcoStatusInfo,
  EqualizerPreset,
  FeatureStatus,
  MprisStatusInfo,
  OfflineDownloadItem,
  OPTIONAL_FEATURE_LABELS,
  ResilienceStatusInfo,
  StatusResponse,
  TvAutoActivateMode,
  TvVisualizerStyle,
  normalizeFeatureStatuses,
} from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
import { setUiLanguage, SUPPORTED_LOCALES, type UiLanguageSetting, useTranslation } from "../../i18n";
import { DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { ChordBindingsCard } from "./ChordBindingsCard";
import { ResetStatsConfirmModal } from "../stats/StatsTab";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import {
  EQ_PRESET_CURVES,
  normalizeEqBands,
  renderEqBandFaders,
} from "../../shared/components/EqBandFaders";
import { EQ_PRESET_LABELS } from "../soundtracks/soundtrackUtils";

import {
  ACCENT_THEME_OPTIONS,
  EQ_PRESET_ROWS,
  LOCALE_LABELS,
  buildFullChordBindings,
  clampFromMeta,
  getSettingMeta,
} from "./settingsCardHelpers";

export {
  ACCENT_THEME_OPTIONS,
  EQ_PRESET_ROWS,
  LOCALE_LABELS,
  buildFullChordBindings,
  clampFromMeta,
  getSettingMeta,
};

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

export interface SettingsTabProps {
  status: StatusResponse | null;
  ecoStatus?: EcoStatusInfo | null;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
  travelModeEnabled?: boolean;
  travelModeAutoEnabled?: boolean;
  onToggleTravelMode?: (enabled: boolean, manual?: boolean, autoEnabled?: boolean) => void | Promise<void>;
  offlineMinFreeGb?: number;
  offlineStoragePath?: string;
  onReloadOfflineDownloads?: () => void;
  featureStatuses?: FeatureStatus[];
  onFeatureToggled?: (nextStatuses: FeatureStatus[]) => void;
  onLaunchOnboarding?: () => void;
}

export const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0 } as const;

export function useEscapeAndRestoreFocus(
  modalRef: RefObject<HTMLDivElement | null>,
  onCancel: () => void,
) {
  const previousFocusRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    previousFocusRef.current =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    const rafId =
      typeof requestAnimationFrame === "function"
        ? requestAnimationFrame(() => {
            const target = modalRef.current?.querySelector('button, [tabindex="0"]') as HTMLElement | null;
            target?.focus?.();
          })
        : 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      }
    };
    if (typeof window !== "undefined") window.addEventListener("keydown", onKeyDown, true);
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) cancelAnimationFrame(rafId);
      if (typeof window !== "undefined") window.removeEventListener("keydown", onKeyDown, true);
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [modalRef, onCancel]);
}

export const BulkDeleteConfirmModal: FC<{
  count: number;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ count, isBusy, onCancel, onConfirm }) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
  useEscapeAndRestoreFocus(modalRef, onCancel);

  return (
    <div
      ref={modalRef}
      data-testid="bulk-delete-confirm-modal"
      style={{
        position: "fixed", inset: 0, background: "rgba(0,0,0,0.85)",
        display: "flex", alignItems: "center", justifyContent: "center", zIndex: 200,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={() => onCancel()}
        {...({ vgp_oncancel: () => onCancel() } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C", border: "1px solid rgba(255,255,255,0.15)", borderRadius: 14,
          padding: 24, width: 420, maxWidth: "90%", display: "flex", flexDirection: "column", gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FF5555" }}>
          Remove All Offline Downloads
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          {`Are you sure you want to remove all ${count} offline downloads? Cached audio will be deleted from this device.`}
        </p>
        <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <DeckifyPillButton
            data-testid="cancel-bulk-delete-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
            style={{ ...COMPACT_BTN_STYLE, borderRadius: 4 }}
          >
            Cancel
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="confirm-bulk-delete-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              ...COMPACT_BTN_STYLE,
              borderRadius: 4,
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
            }}
          >
            {isBusy ? "Removing..." : "Remove All Offline Downloads"}
          </DeckifyPillButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

export function formatBytesMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(0)} MB`;
}

interface OutboxStateView {
  pendingCount: number;
  failedCount: number;
  pending: Array<{ id: number; mutation_type: string; target_uri: string; created_at: number }>;
  failed: Array<{ id: number; mutation_type: string; target_uri: string; last_error?: string; http_status?: number }>;
}

export function getTextFieldValue(event: unknown): string {
  if (typeof event === "string") return event;
  if (event && typeof event === "object" && "target" in event) {
    const target = (event as { target?: { value?: unknown } }).target;
    if (typeof target?.value === "string") return target.value;
  }
  return "";
}

export async function fetchOfflineDownloadsList(
  setState: (v: { items: OfflineDownloadItem[]; freeGb: number | null; loaded: boolean }) => void,
) {
  try {
    const res = await rpcClient.getOfflineDownloadsList();
    if (res?.ok) {
      setState({
        items: Array.isArray(res.items) ? res.items : [],
        freeGb: typeof res.disk?.free_gb === "number" ? res.disk.free_gb : null,
        loaded: true,
      });
    }
  } catch (err) {
    console.debug("[SettingsTab] Failed to load offline downloads:", err);
  }
}

export async function fetchCacheAndOutbox(
  cacheQuotaMb: number,
  setCacheUsage: (v: { usedMb: number; quotaMb: number }) => void,
  setOutboxState: (v: OutboxStateView) => void,
) {
  try {
    const usage = await rpcClient.getCacheUsage();
    if (usage?.ok) {
      setCacheUsage({
        usedMb: Number(usage.used_mb ?? 0),
        quotaMb: Number(usage.quota_mb ?? cacheQuotaMb),
      });
    }
  } catch (err) {
    console.debug("[SettingsTab] Failed to load cache usage:", err);
  }
  try {
    const outbox = await rpcClient.getOfflineOutboxState();
    if (outbox) {
      setOutboxState({
        pendingCount: Number(outbox.pending_count ?? 0),
        failedCount: Number(outbox.failed_count ?? 0),
        pending: Array.isArray(outbox.pending) ? outbox.pending : [],
        failed: Array.isArray(outbox.failed) ? outbox.failed : [],
      });
    }
  } catch (err) {
    console.debug("[SettingsTab] Failed to load offline outbox:", err);
  }
}

export function useOfflineOutboxActions(opts: {
  cacheQuotaMb: number;
  setCacheUsage: (v: { usedMb: number; quotaMb: number }) => void;
  setOutboxState: (v: OutboxStateView) => void;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const { t } = useTranslation();
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [isSyncingOutbox, setIsSyncingOutbox] = useState(false);
  const reload = useCallback(
    () => fetchCacheAndOutbox(opts.cacheQuotaMb, opts.setCacheUsage, opts.setOutboxState),
    [opts.cacheQuotaMb, opts.setCacheUsage, opts.setOutboxState],
  );

  const handleClearAllCache = async () => {
    if (isClearingCache) return;
    setIsClearingCache(true);
    try {
      const res = await rpcClient.clearAllCache();
      if (res?.ok) {
        opts.showToast(t("settings.clearCacheSuccess", { count: String(res.cleared_entries ?? 0) }));
        await reload();
      } else {
        opts.showToast(res?.error || "Failed to clear cache");
      }
    } catch {
      opts.showToast("Failed to clear cache");
    } finally {
      setIsClearingCache(false);
    }
  };

  const runOutboxAction = async (
    action: () => Promise<{ ok?: boolean; error?: string | null; replayed?: number; cleared?: number; dismissed?: number } | null | undefined>,
    successMsg: (r: { replayed?: number; cleared?: number; dismissed?: number }) => string,
    errorMsg: string,
    refreshAfter = false,
  ) => {
    if (isSyncingOutbox) return;
    setIsSyncingOutbox(true);
    try {
      const res = await action();
      if (res?.ok) opts.showToast(successMsg(res));
      else if (errorMsg) opts.showToast(res?.error || errorMsg);
      await reload();
      if (refreshAfter) opts.refreshStatus();
    } catch {
      opts.showToast(errorMsg || "Offline queue action failed");
    } finally {
      setIsSyncingOutbox(false);
    }
  };

  return {
    isClearingCache,
    isSyncingOutbox,
    reload,
    handleClearAllCache,
    handleSyncNowOutbox: () =>
      runOutboxAction(() => rpcClient.replayOfflineMutations(), (r) => `Synced ${r.replayed ?? 0} offline change(s)`, "Failed to sync offline queue", true),
    handleClearOutbox: () =>
      runOutboxAction(() => rpcClient.clearOfflineOutbox(null), (r) => `Cleared ${r.cleared ?? 0} queued item(s)`, "Failed to clear offline queue"),
    handleDismissFailedOutbox: () =>
      runOutboxAction(() => rpcClient.dismissFailedOutboxItems(), (r) => `Dismissed ${r.dismissed ?? 0} failed item(s)`, "Failed to dismiss failed items"),
  };
}

export function renderOfflineTravelModeCard({
  travelModeEnabled,
  travelModeAutoEnabled,
  travelModeShowWhenOnline,
  onToggleTravel,
  onToggleAutoTravel,
  onToggleShowOnline,
  t,
}: {
  travelModeEnabled: boolean;
  travelModeAutoEnabled: boolean;
  travelModeShowWhenOnline?: boolean;
  onToggleTravel: (val: boolean) => void;
  onToggleAutoTravel: (val: boolean) => void;
  onToggleShowOnline: (val: boolean) => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  return (
  <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
    <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px 0" }}>
      <FaWifi /> Offline &amp; Travel Mode
    </h3>
    <ToggleField
      label={t("settings.travelMode")}
      description="Filter library views to locally downloaded playlists, albums, and episodes"
      checked={travelModeEnabled}
      onChange={onToggleTravel}
    />
    <ToggleField
      label="Auto-Activate on Wi-Fi Disconnect"
      description="Automatically enter Travel Mode when Wi-Fi drops (respects a 10-second wake-from-suspend grace window)"
      checked={travelModeAutoEnabled}
      onChange={onToggleAutoTravel}
    />
    <ToggleField
      label="Show Travel Mode Button When Online"
      description="Display the quick Travel Mode pill in the modal header even when Wi-Fi is connected"
      checked={Boolean(travelModeShowWhenOnline)}
      onChange={onToggleShowOnline}
    />
  </div>
);
}

export function renderOfflineDownloadsList({ items, onRemoveSingle }: {
  items: OfflineDownloadItem[];
  onRemoveSingle: (item: OfflineDownloadItem) => void;
}) {
  if (items.length === 0) {
    return (
      <div style={{ padding: "12px 14px", borderRadius: 8, background: "rgba(255,255,255,0.03)", marginBottom: 12 }}>
        <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>No offline downloads yet</div>
        <div style={{ fontSize: 12, opacity: 0.72, lineHeight: 1.4 }}>
          Switch to Official Spotify Client and select &quot;Download for Offline&quot; on any playlist, album, or podcast episode to listen without Wi-Fi.
        </div>
      </div>
    );
  }
  return (
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
      {items.map((item) => (
        <InteractiveRow key={item.uri} onClick={() => undefined} style={{ justifyContent: "space-between", gap: 8 }}>
          <div style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {item.name}
            </div>
            <div style={{ fontSize: 11, opacity: 0.65 }}>
              {`${item.type}${item.offline_state === "downloading" ? ` · ${item.offline_progress}%` : ""}${item.size_bytes ? ` · ${formatBytesMb(item.size_bytes)}` : ""}`}
            </div>
          </div>
          <DeckifyPillButton
            data-testid={`remove-offline-item-${item.uri}`}
            onClick={() => onRemoveSingle(item)}
            style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, fontSize: 12, padding: "6px 12px" }}
          >
            Remove Download
          </DeckifyPillButton>
        </InteractiveRow>
      ))}
    </Focusable>
  );
};

export function renderOfflineSyncQueueCard({ t, outboxState, isSyncingOutbox, onDismissFailed, onClear, onSyncNow }: {
  t: ReturnType<typeof useTranslation>["t"];
  outboxState: OutboxStateView;
  isSyncingOutbox: boolean;
  onDismissFailed: () => void;
  onClear: () => void;
  onSyncNow: () => void;
}) {
  const isEmpty = outboxState.pendingCount === 0 && outboxState.failedCount === 0;
  return (
    <div
      data-testid="offline-sync-queue-card"
      style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}
    >
      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 8px 0" }}>
        {t("settings.offlineQueueTitle")}
      </h3>
      {isEmpty ? (
        <div data-testid="offline-sync-queue-empty" style={{ padding: "8px 0" }}>
          <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>{t("settings.offlineQueueEmptyHeading")}</div>
          <div style={{ fontSize: 12, opacity: 0.72, lineHeight: 1.45 }}>{t("settings.offlineQueueEmptyBody")}</div>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {outboxState.pendingCount > 0 && (
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              {t("settings.offlineQueuePendingSummary", { count: String(outboxState.pendingCount) })}
            </div>
          )}
          {outboxState.failedCount > 0 && (
            <div
              role="alert"
              data-testid="offline-sync-queue-failed"
              style={{ padding: "8px 10px", borderRadius: 8, background: "rgba(229, 72, 77, 0.14)", border: "1px solid rgba(229, 72, 77, 0.45)", color: "#FF8A8A", fontSize: 12, lineHeight: 1.45 }}
            >
              <div>{t("settings.offlineQueueFailedError", { count: String(outboxState.failedCount) })}</div>
              {outboxState.failed.slice(0, 4).map((item) => (
                <div key={item.id} style={{ marginTop: 4, opacity: 0.9 }}>
                  {`${item.mutation_type} · ${item.target_uri}${item.http_status ? ` (HTTP ${item.http_status})` : ""}`}
                </div>
              ))}
            </div>
          )}
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
            {outboxState.failedCount > 0 && (
              <DeckifyPillButton
                data-testid="dismiss-failed-outbox-btn"
                disabled={isSyncingOutbox}
                onClick={onDismissFailed}
                style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12 }}
              >
                {t("settings.offlineQueueDismissFailed")}
              </DeckifyPillButton>
            )}
            <DeckifyPillButton
              data-testid="clear-outbox-btn"
              disabled={isSyncingOutbox}
              onClick={onClear}
              style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12, color: "#FF5555" }}
            >
              {t("settings.offlineQueueClear")}
            </DeckifyPillButton>
            <DeckifyPillButton
              data-testid="sync-now-outbox-btn"
              disabled={isSyncingOutbox || outboxState.pendingCount === 0}
              onClick={onSyncNow}
              style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12, border: "1px solid var(--deckify-accent, #1DB954)" }}
            >
              {isSyncingOutbox ? t("settings.offlineQueueSyncing") : t("settings.offlineQueueSyncNow")}
            </DeckifyPillButton>
          </Focusable>
        </div>
      )}
    </div>
  );
};

interface OfflineStorageCardProps {
  items: OfflineDownloadItem[];
  freeGb: number | null;
  offlineMinFreeGb: number;
  offlineStoragePath: string;
  cacheQuotaMb: number;
  cacheUsage: { usedMb: number; quotaMb: number };
  isClearingCache: boolean;
  pathInput: string;
  isApplyingPath: boolean;
  onChangePathInput: (val: string) => void;
  onApplyPath: () => void;
  onClearCache: () => void;
  onUpdateSetting: (key: string, value: unknown) => Promise<void>;
  onChangeQuotaLocal: (quota: number) => void;
  onRemoveSingle: (item: OfflineDownloadItem) => void;
  onOpenBulkDelete: () => void;
}

export function sliderBounds(key: string, min: number, max: number, step: number) {
  const meta = getSettingMeta(key);
  return { min: meta?.min ?? min, max: meta?.max ?? max, step: meta?.step ?? step };
}

export function renderOfflineStoragePathRow({ pathInput, isApplyingPath, onChangePathInput, onApplyPath }: {
  pathInput: string;
  isApplyingPath: boolean;
  onChangePathInput: (val: string) => void;
  onApplyPath: () => void;
}) {
  return (
  <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "flex-end", gap: 8, marginTop: 8, marginBottom: 12 }}>
    <div style={{ flex: 1, minWidth: 0 }}>
      <TextField label="Offline Storage Path" value={pathInput} onChange={(e: unknown) => onChangePathInput(getTextFieldValue(e))} />
    </div>
    <DeckifyPillButton data-testid="apply-storage-path-btn" disabled={isApplyingPath} onClick={onApplyPath} style={{ ...COMPACT_BTN_STYLE, borderRadius: 4 }}>
      {isApplyingPath ? "Applying..." : "Apply Storage Path"}
    </DeckifyPillButton>
  </Focusable>
);
}

export function renderOfflineCacheQuotaRow({ t, cacheQuotaMb, usedMb, isClearingCache, onChangeQuota, onClearCache }: {
  t: ReturnType<typeof useTranslation>["t"];
  cacheQuotaMb: number;
  usedMb: number;
  isClearingCache: boolean;
  onChangeQuota: (val: number) => void;
  onClearCache: () => void;
}) {
  const bounds = sliderBounds("features.cache_quota_mb", 250, 1024, 64);
  return (
    <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
      <SliderField
        label={t("settings.cacheQuotaLabel")}
        description={getSettingMeta("features.cache_quota_mb")?.description}
        min={bounds.min} max={bounds.max} step={bounds.step} showValue valueSuffix=" MB" value={cacheQuotaMb}
        onChange={(val: number) => onChangeQuota(clampFromMeta("features.cache_quota_mb", val))}
      />
      <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}>
        <span data-testid="cache-usage-readout" style={{ fontSize: 12, opacity: 0.78 }}>
          {t("settings.cacheUsageReadout", { usedMb: usedMb.toFixed(1), quotaMb: String(cacheQuotaMb) })}
        </span>
        <DeckifyPillButton data-testid="clear-cache-btn" disabled={isClearingCache} onClick={onClearCache} style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, minHeight: 44, padding: "8px 14px", fontSize: 12 }}>
          {isClearingCache ? t("common.loading") : t("settings.clearCacheBtn")}
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
};

export function renderOfflineStorageCard(p: OfflineStorageCardProps & { t: ReturnType<typeof useTranslation>["t"] }) {
  const totalUsageStr = formatBytesMb(p.items.reduce((acc, it) => acc + (it.size_bytes || 0), 0));
  const freeReadout = p.freeGb !== null ? `${p.freeGb.toFixed(1)} GB free` : "Checking disk...";
  const minFreeBounds = sliderBounds("features.offline_min_free_gb", 0.5, 50, 0.5);
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px 0" }}>
        <FaHdd /> Storage &amp; Offline Downloads Manager
      </h3>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10, fontSize: 12 }}>
        <span style={{ fontWeight: 700 }}>{`${freeReadout} · ${p.offlineMinFreeGb.toFixed(1)} GB minimum${totalUsageStr ? ` · ${totalUsageStr} used` : ""}`}</span>
        <span style={{ opacity: 0.7, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{p.offlineStoragePath}</span>
      </div>
      <SliderField
        label="Minimum Free Space Guardrail (GB)"
        min={minFreeBounds.min} max={minFreeBounds.max} step={minFreeBounds.step} showValue valueSuffix=" GB" value={p.offlineMinFreeGb}
        onChange={(val: number) => void p.onUpdateSetting("offline_min_free_gb", clampFromMeta("features.offline_min_free_gb", val, false))}
      />
      {renderOfflineCacheQuotaRow({ cacheQuotaMb: p.cacheQuotaMb, usedMb: p.cacheUsage.usedMb, isClearingCache: p.isClearingCache, onChangeQuota: (clamped) => { p.onChangeQuotaLocal(clamped); void p.onUpdateSetting("cache_quota_mb", clamped); }, onClearCache: p.onClearCache, t: p.t })}
      {renderOfflineStoragePathRow({ pathInput: p.pathInput, isApplyingPath: p.isApplyingPath, onChangePathInput: p.onChangePathInput, onApplyPath: p.onApplyPath })}
      {renderOfflineDownloadsList({ items: p.items, onRemoveSingle: p.onRemoveSingle })}
      <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end" }}>
        <DeckifyPillButton data-testid="remove-all-offline-btn" disabled={p.items.length === 0} onClick={p.onOpenBulkDelete} style={{ ...COMPACT_BTN_STYLE, borderRadius: 4, color: "#FF5555" }}>
          Remove All Offline Downloads
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
};

export async function applyOfflineStoragePath(opts: {
  pathInput: string;
  setIsApplyingPath: (v: boolean) => void;
  showToast: (msg: string) => void;
  loadDownloads: () => Promise<void>;
  onReloadOfflineDownloads?: () => void;
  refreshStatus: () => void;
}) {
  const trimmed = opts.pathInput.trim();
  if (!trimmed) { opts.showToast("Please enter a valid storage path"); return; }
  opts.setIsApplyingPath(true);
  try {
    const res = await rpcClient.setOfflineStoragePath(trimmed);
    if (res?.ok || res?.success) {
      opts.showToast(`Offline storage path updated: ${res.path || trimmed}`);
      await opts.loadDownloads();
      opts.onReloadOfflineDownloads?.();
      opts.refreshStatus();
    } else {
      opts.showToast(res?.error || "Failed to update offline storage path");
    }
  } catch {
    opts.showToast("Failed to update offline storage path");
  } finally {
    opts.setIsApplyingPath(false);
  }
}

export const OfflineTravelSection: FC<{
  travelModeEnabled: boolean;
  travelModeAutoEnabled: boolean;
  travelModeShowWhenOnline?: boolean;
  offlineMinFreeGb: number;
  offlineStoragePath: string;
  cacheQuotaMb?: number;
  onToggleTravelMode?: (enabled: boolean, manual?: boolean, autoEnabled?: boolean) => void | Promise<void>;
  onUpdateSetting: (key: string, value: unknown) => Promise<void>;
  onReloadOfflineDownloads?: () => void;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}> = ({
  travelModeEnabled, travelModeAutoEnabled, travelModeShowWhenOnline,
  offlineMinFreeGb, offlineStoragePath, cacheQuotaMb = 500,
  onToggleTravelMode, onUpdateSetting, onReloadOfflineDownloads, showToast, refreshStatus,
}) => {
  const { t } = useTranslation();
  const [state, setState] = useState<{ items: OfflineDownloadItem[]; freeGb: number | null; loaded: boolean }>({ items: [], freeGb: null, loaded: false });
  const [pathInput, setPathInput] = useState<string>(offlineStoragePath);
  const [isApplyingPath, setIsApplyingPath] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [cacheUsage, setCacheUsage] = useState<{ usedMb: number; quotaMb: number }>({ usedMb: 0, quotaMb: cacheQuotaMb });
  const [outboxState, setOutboxState] = useState<OutboxStateView>({ pendingCount: 0, failedCount: 0, pending: [], failed: [] });

  useEffect(() => { setPathInput(offlineStoragePath); }, [offlineStoragePath]);
  const loadDownloads = useCallback(() => fetchOfflineDownloadsList(setState), []);
  const outbox = useOfflineOutboxActions({ cacheQuotaMb, setCacheUsage, setOutboxState, showToast, refreshStatus });
  const { reload: reloadOutbox } = outbox;
  useEffect(() => { void loadDownloads(); void reloadOutbox(); }, [loadDownloads, reloadOutbox]);

  const handleTravelToggle = async (val: boolean) => {
    if (onToggleTravelMode) { await onToggleTravelMode(val, true); return; }
    const res = await rpcClient.setTravelMode(val, true);
    showToast(res?.ok ? (val ? "Offline Travel Mode enabled" : "Offline Travel Mode disabled") : (res?.error || "Failed to update Travel Mode"));
    refreshStatus();
  };

  const handleAutoTravelToggle = async (val: boolean) => {
    if (onToggleTravelMode) await onToggleTravelMode(travelModeEnabled, false, val);
    else await rpcClient.setTravelMode(travelModeEnabled, false, val);
    await onUpdateSetting("travel_mode_auto_enabled", val);
    showToast(val ? "Auto Travel Mode enabled" : "Auto Travel Mode disabled");
  };

  const handleRemoveSingle = async (item: OfflineDownloadItem) => {
    try {
      const res = await rpcClient.toggleOfflineDownload(item.uri, false);
      if (res?.ok || res?.success) { showToast(`Removed offline download: ${item.name}`); await loadDownloads(); onReloadOfflineDownloads?.(); }
      else showToast(res?.error || `Failed to remove ${item.name}`);
    } catch { showToast(`Failed to remove ${item.name}`); }
  };

  const handleConfirmBulkDelete = async () => {
    setIsBulkDeleting(true);
    try {
      const res = await rpcClient.removeAllOfflineDownloads();
      if (res?.ok || res?.success) { showToast("All offline downloads removed"); setShowBulkDeleteModal(false); await loadDownloads(); onReloadOfflineDownloads?.(); }
      else showToast(res?.error || "Failed to remove all offline downloads");
    } catch { showToast("Failed to remove all offline downloads"); }
    finally { setIsBulkDeleting(false); }
  };

  return (
    <>
      {renderOfflineTravelModeCard({ travelModeEnabled: travelModeEnabled, travelModeAutoEnabled: travelModeAutoEnabled, travelModeShowWhenOnline: travelModeShowWhenOnline, onToggleTravel: handleTravelToggle, onToggleAutoTravel: handleAutoTravelToggle, onToggleShowOnline: (v) => void onUpdateSetting("travel_mode_show_when_online", v), t })}
      {renderOfflineStorageCard({ items: state.items, freeGb: state.freeGb, offlineMinFreeGb: offlineMinFreeGb, offlineStoragePath: offlineStoragePath, cacheQuotaMb: cacheQuotaMb, cacheUsage: cacheUsage, isClearingCache: outbox.isClearingCache, pathInput: pathInput, isApplyingPath: isApplyingPath, onChangePathInput: setPathInput, onApplyPath: () => void applyOfflineStoragePath({ pathInput, setIsApplyingPath, showToast, loadDownloads, onReloadOfflineDownloads, refreshStatus }), onClearCache: () => void outbox.handleClearAllCache(), onUpdateSetting: onUpdateSetting, onChangeQuotaLocal: (q) => setCacheUsage((prev) => ({ ...prev, quotaMb: q })), onRemoveSingle: (item) => void handleRemoveSingle(item), onOpenBulkDelete: () => setShowBulkDeleteModal(true), t })}
      {renderOfflineSyncQueueCard({ outboxState: outboxState, isSyncingOutbox: outbox.isSyncingOutbox, onDismissFailed: () => void outbox.handleDismissFailedOutbox(), onClear: () => void outbox.handleClearOutbox(), onSyncNow: () => void outbox.handleSyncNowOutbox(), t })}
      {showBulkDeleteModal && (
        <BulkDeleteConfirmModal count={state.items.length} isBusy={isBulkDeleting} onCancel={() => setShowBulkDeleteModal(false)} onConfirm={() => void handleConfirmBulkDelete()} />
      )}
    </>
  );
};

export const CrossfadeSettingRow: FC<{
  initialValue: number;
  audioBackend?: AudioBackend;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}> = ({ initialValue, audioBackend = "librespot", showToast, refreshStatus }) => {
  const [localCrossfade, setLocalCrossfade] = useState<number>(initialValue);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isSpotifyClient = audioBackend === "spotify_client";

  useEffect(() => {
    setLocalCrossfade(initialValue);
  }, [initialValue]);

  useEffect(() => {
    return () => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
      }
    };
  }, []);

  return (
    <div style={{ marginTop: 10, opacity: isSpotifyClient ? 1 : 0.6 }}>
      <SliderField
        label="Crossfade"
        description={
          isSpotifyClient
            ? "Smoothly blend between tracks (0s = Off). Syncs live with Official Spotify Client."
            : "Requires Official Spotify Client. librespot streams a single track at a time and does not support overlapping crossfade."
        }
        disabled={!isSpotifyClient}
        min={getSettingMeta("playback.crossfade_seconds")?.min ?? 0}
        max={getSettingMeta("playback.crossfade_seconds")?.max ?? 12}
        step={getSettingMeta("playback.crossfade_seconds")?.step ?? 1}
        showValue
        valueSuffix="s"
        value={localCrossfade}
        onChange={(val: number) => {
          if (!isSpotifyClient) {
            return;
          }
          const clamped = clampFromMeta("playback.crossfade_seconds", val);
          setLocalCrossfade(clamped);
          if (timerRef.current) {
            clearTimeout(timerRef.current);
          }
          timerRef.current = setTimeout(async () => {
            try {
              const res = await rpcClient.setSetting("crossfade_seconds", clamped);
              if (res?.ok) {
                refreshStatus();
              } else {
                setLocalCrossfade(initialValue);
                showToast("Failed to save Crossfade setting — please try again.");
              }
            } catch {
              setLocalCrossfade(initialValue);
              showToast("Failed to save Crossfade setting — please try again.");
            }
          }, 300);
        }}
      />
    </div>
  );
};

export type SettingsMap = Record<string, unknown>;

export function readBoolSetting(local: SettingsMap, remote: SettingsMap | undefined, key: string, fallback: boolean): boolean {
  const val = local[key] ?? remote?.[key];
  return typeof val === "boolean" ? val : Boolean(val ?? fallback);
}

export function readNumSetting(local: SettingsMap, remote: SettingsMap | undefined, key: string, fallback: number): number {
  const val = Number(local[key] ?? remote?.[key] ?? fallback);
  return Number.isFinite(val) ? val : fallback;
}

export function readStrSetting(local: SettingsMap, remote: SettingsMap | undefined, key: string, fallback: string): string {
  const val = local[key] ?? remote?.[key];
  return typeof val === "string" && val.length > 0 ? val : fallback;
}

export function useSettingsEventListeners({
  refreshStatus,
  loadAudioSinks,
  setLocalSettings,
  setLiveResilienceStatus,
  setLiveMprisStatus,
  setLiveGameOverride,
  setLiveEcoStatus,
}: {
  refreshStatus: () => void;
  loadAudioSinks: () => void;
  setLocalSettings: React.Dispatch<React.SetStateAction<SettingsMap>>;
  setLiveResilienceStatus: (v: ResilienceStatusInfo | null) => void;
  setLiveMprisStatus: (v: MprisStatusInfo | null) => void;
  setLiveGameOverride: (v: ActiveGameOverrideInfo | null) => void;
  setLiveEcoStatus: (v: EcoStatusInfo | null) => void;
}) {
  useEffect(() => {
    const handler = (st: unknown) => {
      if (st && typeof st === "object") setLocalSettings((prev) => ({ ...prev, ...(st as SettingsMap) }));
    };
    const l = addEventListener<[unknown]>("settings_changed", handler);
    return () => { removeEventListener("settings_changed", l); };
  }, [setLocalSettings]);

  useEffect(() => {
    const handler = () => { refreshStatus(); loadAudioSinks(); };
    const l = addEventListener<[unknown]>("dock_audio_switched", handler);
    return () => { removeEventListener("dock_audio_switched", l); };
  }, [refreshStatus, loadAudioSinks]);

  useEffect(() => {
    const handler = (data: unknown) => {
      if (data && typeof data === "object") setLiveResilienceStatus(data as ResilienceStatusInfo);
      refreshStatus();
    };
    const l = addEventListener<[unknown]>("resilience_status", handler);
    return () => { removeEventListener("resilience_status", l); };
  }, [refreshStatus, setLiveResilienceStatus]);

  useEffect(() => {
    const handler = (data: unknown) => {
      if (data && typeof data === "object") setLiveMprisStatus(data as MprisStatusInfo);
      refreshStatus();
    };
    const l = addEventListener<[unknown]>("mpris_status", handler);
    return () => { removeEventListener("mpris_status", l); };
  }, [refreshStatus, setLiveMprisStatus]);

  useEffect(() => {
    const handler = (data: unknown) => {
      const obj = data && typeof data === "object" ? (data as Record<string, unknown>) : null;
      if (obj && obj.active && obj.eq_preset) {
        setLiveGameOverride({ app_id: typeof obj.app_id === "number" ? obj.app_id : null, app_name: String(obj.app_name || ""), eq_preset: obj.eq_preset as EqualizerPreset });
      } else {
        setLiveGameOverride(null);
      }
      refreshStatus();
    };
    const l = addEventListener<[unknown]>("game_audio_override_changed", handler);
    return () => { removeEventListener("game_audio_override_changed", l); };
  }, [refreshStatus, setLiveGameOverride]);

  useEffect(() => {
    const handler = (data: unknown) => {
      if (data && typeof data === "object") setLiveEcoStatus(data as EcoStatusInfo);
      refreshStatus();
    };
    const l = addEventListener<[unknown]>("eco_status_changed", handler);
    return () => { removeEventListener("eco_status_changed", l); };
  }, [refreshStatus, setLiveEcoStatus]);
}

export function useSettingsEqState(status: StatusResponse | null, showToast: (msg: string) => void, refreshStatus: () => void) {
  const [localEqPreset, setLocalEqPreset] = useState<EqualizerPreset>(
    () => (status?.settings?.eq_preset as EqualizerPreset) || "flat",
  );
  const [localCustomBands, setLocalCustomBands] = useState<number[]>(() =>
    normalizeEqBands(status?.settings?.eq_custom_bands),
  );
  const [localBands, setLocalBands] = useState<number[]>(() => {
    const preset = (status?.settings?.eq_preset as EqualizerPreset) || "flat";
    return preset === "custom"
      ? normalizeEqBands(status?.settings?.eq_custom_bands)
      : [...(EQ_PRESET_CURVES[preset] || EQ_PRESET_CURVES.flat)];
  });
  const [preampMode, setPreampMode] = useState<"auto" | "manual">(() =>
    status?.settings?.eq_preamp_mode === "manual" ? "manual" : "auto",
  );
  const [preampDb, setPreampDb] = useState<number>(() => {
    const raw = Number(status?.settings?.eq_preamp_db ?? 0);
    return Number.isFinite(raw) ? Math.min(6, Math.max(-12, Math.round(raw * 2) / 2)) : 0;
  });
  const eqDirtyUntilRef = useRef<number>(0);
  const lastSyncedEqRef = useRef<string>("");
  const localBandsRef = useRef<number[]>(localBands);
  localBandsRef.current = localBands;
  const preampModeRef = useRef<"auto" | "manual">(preampMode);
  preampModeRef.current = preampMode;
  const preampDbRef = useRef<number>(preampDb);
  preampDbRef.current = preampDb;

  const syncFromSettings = useCallback((settings: SettingsMap) => {
    const nextPreset = (settings.eq_preset as EqualizerPreset) || "flat";
    const nextCustom = normalizeEqBands(settings.eq_custom_bands);
    const nextMode: "auto" | "manual" = settings.eq_preamp_mode === "manual" ? "manual" : "auto";
    const rawDb = Number(settings.eq_preamp_db ?? 0);
    const nextDb = Number.isFinite(rawDb) ? Math.min(6, Math.max(-12, Math.round(rawDb * 2) / 2)) : 0;
    const sig = `${nextPreset}:${nextCustom.join(",")}:${nextMode}:${nextDb}`;
    if (nowMs() < eqDirtyUntilRef.current || sig === lastSyncedEqRef.current) return;
    lastSyncedEqRef.current = sig;
    setLocalEqPreset(nextPreset);
    setLocalCustomBands(nextCustom);
    setPreampMode(nextMode);
    setPreampDb(nextDb);
    preampModeRef.current = nextMode;
    preampDbRef.current = nextDb;
    const resolved = nextPreset === "custom" ? nextCustom : [...(EQ_PRESET_CURVES[nextPreset] || EQ_PRESET_CURVES.flat)];
    localBandsRef.current = resolved;
    setLocalBands(resolved);
  }, []);

  const handleBandChange = useCallback(async (idx: number, rawVal: number) => {
    const clamped = Math.min(12, Math.max(-12, Math.round(rawVal * 2) / 2));
    const nextBands = localBandsRef.current.map((b, i) => (i === idx ? clamped : b));
    localBandsRef.current = nextBands;
    eqDirtyUntilRef.current = nowMs() + 2500;
    lastSyncedEqRef.current = `custom:${nextBands.join(",")}`;
    setLocalBands(nextBands);
    setLocalCustomBands(nextBands);
    setLocalEqPreset("custom");
    const res = await rpcClient.setEqBands(nextBands);
    if (res && res.ok === false) showToast("Equalizer engine unavailable — routed directly to hardware output");
  }, [showToast]);

  const handleSelectPreset = useCallback(async (eq: { id: EqualizerPreset; label: string }) => {
    eqDirtyUntilRef.current = nowMs() + 2500;
    setLocalEqPreset(eq.id);
    const resolved = eq.id === "custom" ? [...localCustomBands] : [...EQ_PRESET_CURVES[eq.id]];
    localBandsRef.current = resolved;
    setLocalBands(resolved);
    lastSyncedEqRef.current = `${eq.id}:${localCustomBands.join(",")}`;
    const res = await rpcClient.setSetting("eq_preset", eq.id);
    if (res && res.ok === false) showToast("Equalizer engine unavailable — routed directly to hardware output");
    else { showToast(`Audio preset: ${eq.label}`); refreshStatus(); }
  }, [localCustomBands, refreshStatus, showToast]);

  const handlePreampModeChange = useCallback(async (mode: "auto" | "manual") => {
    eqDirtyUntilRef.current = nowMs() + 2500;
    preampModeRef.current = mode;
    setPreampMode(mode);
    const res = await rpcClient.setEqPreamp(mode, preampDbRef.current);
    if (res && res.ok === false) showToast("Equalizer engine unavailable — preamp not saved");
    else refreshStatus();
  }, [refreshStatus, showToast]);

  const handlePreampDbChange = useCallback(async (rawDb: number) => {
    const clamped = Math.min(6, Math.max(-12, Math.round(rawDb * 2) / 2));
    eqDirtyUntilRef.current = nowMs() + 2500;
    preampModeRef.current = "manual";
    preampDbRef.current = clamped;
    setPreampMode("manual");
    setPreampDb(clamped);
    const res = await rpcClient.setEqPreamp("manual", clamped);
    if (res && res.ok === false) showToast("Equalizer engine unavailable — preamp not saved");
    else refreshStatus();
  }, [refreshStatus, showToast]);

  return {
    localEqPreset,
    localBands,
    preampMode,
    preampDb,
    syncFromSettings,
    handleBandChange,
    handleSelectPreset,
    handlePreampModeChange,
    handlePreampDbChange,
  };
}

export function renderDevDeprecationBanner({ warnings }: {
  warnings: Array<{ category: string; key: string; replacement?: string; message?: string }>;
}) {
  return (
  <div
    data-testid="dev-deprecation-banner"
    style={{
      marginBottom: 16, padding: "12px 16px", borderRadius: 8,
      background: "rgba(255, 193, 7, 0.14)", border: "1px solid rgba(255, 193, 7, 0.35)", color: "#FFD54F",
    }}
  >
    <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.2, marginBottom: 4 }}>
      {`Dev Notice: ${warnings.length} deprecated v1 setting key(s) or legacy API alias(es) used this session. Check Decky logs for migration details.`}
    </div>
    {warnings.slice(0, 4).map((w, idx) => (
      <div key={`${w.category}:${w.key}:${idx}`} style={{ fontSize: 14, fontWeight: 400, lineHeight: 1.5, opacity: 0.9 }}>
        {`${w.key}${w.replacement ? ` \u2192 ${w.replacement}` : ""}`}
      </div>
    ))}
  </div>
);
}

export function renderToggleRowBadge(props: {
  active: boolean;
  label: string;
  description?: string;
  marginBottom?: number;
  marginTop?: number;
  minHeight?: number;
  onClick: () => void;
}) {
  const { active, label, description, marginBottom = 0, marginTop = 0, minHeight, onClick } = props;
  return (
    <InteractiveRow onClick={onClick} active={active} style={{ justifyContent: "space-between", marginBottom, marginTop, minHeight }}>
      <div>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{label}</div>
        {description && <div style={{ fontSize: 11, opacity: 0.6 }}>{description}</div>}
      </div>
      <span style={{ fontSize: 12, fontWeight: 700, color: active ? "var(--deckify-accent, #1DB954)" : "#888" }}>
        {active ? "ON" : "OFF"}
      </span>
    </InteractiveRow>
  );
}

export function renderPlaybackEngineCard({ t, audioBackend, audioQuality, officialClientStatus, checkOfficialClient, showToast, refreshStatus }: {
  t: ReturnType<typeof useTranslation>["t"];
  audioBackend: AudioBackend;
  audioQuality: string;
  officialClientStatus: { running: boolean; logged_in: boolean } | null;
  checkOfficialClient: () => void;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const clientDesc = officialClientStatus?.logged_in
    ? "Connected & Logged In via Spotify Connect"
    : officialClientStatus?.running
    ? "Running (Awaiting Login/Zeroconf link)"
    : "Not detected / starting";
  const qualities = getSettingMeta("audio.audio_quality")?.options ?? ["96", "160", "320", "lossless"];
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>{t("settings.playbackEngine")}</h3>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 10, marginBottom: 14 }}>
        <InteractiveRow
          onClick={async () => { await rpcClient.setSetting("audio_backend", "librespot"); showToast("Switched to Librespot"); refreshStatus(); }}
          active={audioBackend === "librespot"}
          style={{ flex: 1, justifyContent: "center", padding: "10px", fontWeight: 700 }}
        >
          Librespot (Built-in)
        </InteractiveRow>
        <InteractiveRow
          onClick={async () => { await rpcClient.setSetting("audio_backend", "spotify_client"); showToast("Switched to Official Spotify Client"); refreshStatus(); checkOfficialClient(); }}
          active={audioBackend === "spotify_client"}
          style={{ flex: 1, justifyContent: "center", padding: "10px", fontWeight: 700 }}
        >
          Official Spotify Client
        </InteractiveRow>
      </Focusable>
      {audioBackend === "spotify_client" && (
        <div style={{ marginBottom: 14, padding: 10, borderRadius: 8, background: "rgba(255,255,255,0.06)", display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 700 }}>Official Client Link</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>{clientDesc}</div>
          </div>
          <InteractiveRow onClick={checkOfficialClient} style={{ padding: "5px 12px", fontSize: 11, background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700 }}>
            Check Status
          </InteractiveRow>
        </div>
      )}
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>{t("settings.audioQuality")}</h3>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
        {qualities.map((q) => {
          const disabled = q === "lossless" && audioBackend !== "spotify_client";
          return (
            <InteractiveRow
              key={q}
              onClick={async () => {
                if (disabled) return;
                await rpcClient.setSetting("audio_quality", q);
                showToast(`Quality set to ${q === "lossless" ? "FLAC Lossless" : q + " kbps"}`);
                refreshStatus();
              }}
              active={audioQuality === q}
              style={{ flex: 1, justifyContent: "center", padding: "8px", fontWeight: 700, fontSize: 12, opacity: disabled ? 0.35 : 1 }}
            >
              {q === "lossless" ? "FLAC Lossless" : `${q}k`}
            </InteractiveRow>
          );
        })}
      </Focusable>
    </div>
  );
};

export function renderNormalisationDetails({ t, preGain, localSettings, remoteSettings, updateSetting, showToast, refreshStatus }: {
  t: ReturnType<typeof useTranslation>["t"];
  preGain: number;
  localSettings: SettingsMap;
  remoteSettings: SettingsMap | undefined;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const gainTypeOptions = (getSettingMeta("audio.normalisation_gain_type")?.options ?? ["track", "album", "auto"]).map(
    (opt) => ({ data: opt, label: opt.charAt(0).toUpperCase() + opt.slice(1) }),
  );
  const defaultGain = String(getSettingMeta("audio.normalisation_gain_type")?.default ?? "track");
  return (
    <div style={{ paddingLeft: 12, borderLeft: "2px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.4)", marginTop: 6 }}>
      <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 6 }}>Normalisation Pre-Gain:</div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6 }}>
        {[-5.0, 0.0, 3.0, 6.0].map((gain) => (
          <InteractiveRow
            key={gain}
            onClick={async () => { await rpcClient.setSetting("normalisation_pregain", gain); showToast(`Pre-gain: ${gain > 0 ? "+" : ""}${gain} dB`); refreshStatus(); }}
            active={preGain === gain}
            style={{ flex: 1, justifyContent: "center", fontSize: 11, fontWeight: 700, padding: "6px" }}
          >
            {gain > 0 ? `+${gain}` : gain} dB
          </InteractiveRow>
        ))}
      </Focusable>
      <div style={{ marginTop: 10 }}>
        <DropdownItem
          label={t("settings.normalisationGainType")}
          description="Choose how ReplayGain target loudness is computed"
          rgOptions={gainTypeOptions}
          selectedOption={readStrSetting(localSettings, remoteSettings, "normalisation_gain_type", defaultGain)}
          onChange={(opt: { data: string }) => { void updateSetting("normalisation_gain_type", opt.data); }}
        />
      </div>
    </div>
  );
};

export function renderAudiophileFeaturesCard({ t, status, localSettings, audioBackend, updateSetting, showToast, refreshStatus }: {
  t: ReturnType<typeof useTranslation>["t"];
  status: StatusResponse | null;
  localSettings: SettingsMap;
  audioBackend: AudioBackend;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const toggleRaw = async (key: string, label: string, cur: boolean) => {
    await rpcClient.setSetting(key, !cur);
    showToast(!cur ? `${label} enabled` : `${label} disabled`);
    refreshStatus();
  };
  const bitPerfect = readBoolSetting(localSettings, rs, "bit_perfect_clock", true);
  const gapless = readBoolSetting(localSettings, rs, "gapless", true);
  const autoplay = readBoolSetting(localSettings, rs, "autoplay", true);
  const normalisation = readBoolSetting(localSettings, rs, "normalisation", true);
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 10 }}>Playback &amp; Audiophile Features</h3>
      {renderToggleRowBadge({ active: bitPerfect, label: "Bit-Perfect Output Clock", description: "Direct sample rate sync (44.1/48kHz), prevents ALSA jitter", marginBottom: 10, onClick: () => void toggleRaw("bit_perfect_clock", "Bit-Perfect Clock", bitPerfect) })}
      {renderToggleRowBadge({ active: gapless, label: "Gapless Playback", description: "Seamless transition between consecutive album tracks", marginBottom: 10, onClick: () => void toggleRaw("gapless", "Gapless playback", gapless) })}
      {renderToggleRowBadge({ active: autoplay, label: "Autoplay Similar Music", description: "Keep music streaming automatically when queue finishes", marginBottom: 10, onClick: () => void toggleRaw("autoplay", "Autoplay", autoplay) })}
      {renderToggleRowBadge({ active: normalisation, label: "Volume Normalisation", description: "Equalize track volumes (ReplayGain)", marginBottom: normalisation ? 8 : 0, onClick: () => void toggleRaw("normalisation", "Volume Normalisation", normalisation) })}
      {normalisation && renderNormalisationDetails({ preGain: readNumSetting(localSettings, rs, "normalisation_pregain", 0), localSettings: localSettings, remoteSettings: rs, updateSetting: updateSetting, showToast: showToast, refreshStatus: refreshStatus, t })}
      <CrossfadeSettingRow initialValue={readNumSetting(localSettings, rs, "crossfade_seconds", 0)} audioBackend={status?.audio_backend ?? audioBackend} showToast={showToast} refreshStatus={refreshStatus} />
    </div>
  );
};

export function renderEqualizerOverrideBanner({ liveGameOverride }: { liveGameOverride: ActiveGameOverrideInfo }) {
  return (
  <>
    <div
      data-testid="active-game-eq-override-badge"
      style={{
        display: "flex", alignItems: "center", width: "100%", boxSizing: "border-box", minWidth: 0, marginBottom: 6,
        padding: "4px 10px", borderRadius: 6, background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
        color: "var(--deckify-accent, #1DB954)", fontSize: 12, fontWeight: 700, lineHeight: 1.3,
      }}
    >
      <span style={{ flexShrink: 0, whiteSpace: "pre" }}>Active Game EQ Override: </span>
      <span style={{ flex: "0 1 auto", minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {liveGameOverride.app_name || `App ${liveGameOverride.app_id}`}
      </span>
      <span style={{ flexShrink: 0, whiteSpace: "pre" }}>
        {` (${EQ_PRESET_LABELS[liveGameOverride.eq_preset] ?? liveGameOverride.eq_preset})`}
      </span>
    </div>
    <div style={{ fontSize: 14, fontWeight: 400, lineHeight: 1.5, opacity: 0.75, marginBottom: 10 }}>
      {`Edits below update your global baseline and apply automatically after ${liveGameOverride.app_name || "the active game"} exits.`}
    </div>
  </>
);
}

export function renderEqualizerSettingsCard({
  localEqPreset,
  localBands,
  liveGameOverride,
  onSelectPreset,
  onBandChange,
  hasAcp5x,
  preampMode = "auto",
  preampDb = 0,
  onPreampModeChange,
  onPreampDbChange,
  t,
}: {
  localEqPreset: EqualizerPreset;
  localBands: number[];
  liveGameOverride: ActiveGameOverrideInfo | null;
  onSelectPreset: (eq: { id: EqualizerPreset; label: string }) => void;
  onBandChange: (idx: number, rawVal: number) => void;
  hasAcp5x?: boolean;
  preampMode?: "auto" | "manual";
  preampDb?: number;
  onPreampModeChange?: (mode: "auto" | "manual") => void;
  onPreampDbChange?: (db: number) => void;
  t?: ReturnType<typeof useTranslation>["t"];
}) {
  const maxBand = Math.max(0, ...localBands);
  const autoPreamp = maxBand > 0 ? -maxBand : 0;
  const clampedManualDb = Math.min(6, Math.max(-12, Math.round(preampDb * 2) / 2));
  const effectivePreampDb = preampMode === "manual" ? clampedManualDb : autoPreamp;
  const peakHeadroomDb = effectivePreampDb + maxBand;
  const hasClipRisk = peakHeadroomDb > 0.0;
  const hideDeckSpeakers = hasAcp5x === false;
  const visibleRows = EQ_PRESET_ROWS.map((row) =>
    row.filter((eq) => !(hideDeckSpeakers && eq.id === "deck_speakers")),
  );
  const tr = (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string, params?: Record<string, string | number>) =>
    t ? t(key, params) : fallback;

  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: liveGameOverride?.eq_preset ? 6 : 10 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: 0, display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
          <FaSlidersH /> Equalizer &amp; Audio Presets
        </h3>
        {localEqPreset === "flat" && preampMode === "auto" ? (
          <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.6, flexShrink: 0 }}>
            {tr("audioDsp.preampBypass", "Bypass (0.0 dB)")}
          </span>
        ) : (
          <span style={{ fontSize: 12, fontWeight: 700, color: hasClipRisk ? "#FFA726" : "var(--deckify-accent, #1DB954)", flexShrink: 0 }}>
            {`Preamp: ${effectivePreampDb > 0 ? "+" : ""}${effectivePreampDb.toFixed(1)} dB`}
          </span>
        )}
      </div>
      {liveGameOverride?.eq_preset && renderEqualizerOverrideBanner({ liveGameOverride: liveGameOverride })}
      {visibleRows.map((row, rowIdx) => (
        <Focusable key={rowIdx} flow-children="horizontal" style={{ display: "flex", gap: 8, marginBottom: rowIdx === 0 ? 8 : 12 }}>
          {row.map((eq) => (
            <InteractiveRow key={eq.id} onClick={() => onSelectPreset(eq)} active={localEqPreset === eq.id} style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
              {eq.id === "tv_soundbar" ? tr("audioDsp.presetTvSoundbar", eq.label) : eq.label}
            </InteractiveRow>
          ))}
        </Focusable>
      ))}
      <div style={{ marginBottom: 14, padding: "10px 12px", borderRadius: 8, background: "rgba(255,255,255,0.03)" }}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
          <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.85 }}>
            {tr("audioDsp.preampModeLabel", "Preamp Mode")}
          </span>
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6 }}>
            {(["auto", "manual"] as const).map((mode) => (
              <InteractiveRow
                key={mode}
                data-testid={`eq-preamp-mode-${mode}`}
                active={preampMode === mode}
                onClick={() => onPreampModeChange?.(mode)}
                style={{ minHeight: 32, padding: "4px 12px", fontSize: 12, fontWeight: 700, justifyContent: "center" }}
              >
                {mode === "auto" ? tr("audioDsp.preampAuto", "Auto") : tr("audioDsp.preampManual", "Manual")}
              </InteractiveRow>
            ))}
          </Focusable>
        </div>
        <SliderField
          label={tr("audioDsp.preampDbLabel", `Preamp Gain (${effectivePreampDb.toFixed(1)} dB)`, { db: effectivePreampDb.toFixed(1) })}
          min={-12}
          max={6}
          step={0.5}
          showValue
          value={effectivePreampDb}
          onChange={(val: number) => {
            const snapped = Math.min(6, Math.max(-12, Math.round(val * 2) / 2));
            onPreampDbChange?.(snapped);
          }}
        />
        {hasClipRisk && (
          <div
            data-testid="eq-clip-warning"
            role="status"
            style={{
              marginTop: 8,
              padding: "6px 10px",
              borderRadius: 6,
              background: "rgba(255, 167, 38, 0.16)",
              border: "1px solid rgba(255, 167, 38, 0.4)",
              color: "#FFB74D",
              fontSize: 12,
              fontWeight: 700,
              lineHeight: 1.3,
            }}
          >
            {tr(
              "audioDsp.preampClipWarning",
              `Clipping risk: peak +${peakHeadroomDb.toFixed(1)} dB exceeds 0.0 dB headroom`,
              { db: peakHeadroomDb.toFixed(1) },
            )}
          </div>
        )}
      </div>
      {renderEqBandFaders({ bands: localBands, onBandChange })}
    </div>
  );
};

export function renderAudioSinksCard({ audioSinks, loadAudioSinks, refreshStatus, showToast }: {
  audioSinks: AudioSinkInfo[];
  loadAudioSinks: () => Promise<void>;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  return (
  <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
    <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>Audio Output Sink (PipeWire)</h3>
    <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
      {audioSinks.map((s) => {
        const isActive = s.is_active ?? s.is_default;
        return (
          <InteractiveRow
            key={s.name}
            onClick={async () => {
              const res = await rpcClient.setAudioSink(s.name);
              showToast(res?.ok !== false ? `Output set to ${s.description || s.name}` : (res?.error || "Failed to switch audio output"));
              await loadAudioSinks();
              refreshStatus();
            }}
            active={isActive}
            style={{ justifyContent: "space-between" }}
          >
            <span style={{ fontSize: 12, fontWeight: 600 }}>{s.description || s.name}</span>
            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
              {s.is_default && <span style={{ fontSize: 11, opacity: 0.6, fontWeight: 600 }}>Default</span>}
              {isActive && <span style={{ fontSize: 11, color: "var(--deckify-accent, #1DB954)", fontWeight: 700 }}>Active</span>}
            </span>
          </InteractiveRow>
        );
      })}
    </Focusable>
  </div>
);
}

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

export function renderHeldBookmarkBanner({ bookmark, reasonLabel, onResume, onDismiss }: {
  bookmark: NonNullable<ResilienceStatusInfo["held_bookmark"]>;
  reasonLabel: string;
  onResume: () => void;
  onDismiss: () => void;
}) {
  return (
  <div style={{ marginTop: 12, padding: 10, borderRadius: 8, background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.08)", border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.25)" }}>
    <div style={{ fontSize: 12, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 4 }}>
      Held Session Bookmark:{" "}
      {bookmark.track_name ? `${bookmark.track_name}${bookmark.artist ? ` — ${bookmark.artist}` : ""}` : bookmark.track_uri}
    </div>
    <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 8 }}>{reasonLabel}</div>
    <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
      <DialogButton
        onGamepadFocus={() => undefined}
        onGamepadBlur={() => undefined}
        style={{ minWidth: "auto", padding: "6px 12px", fontSize: 12, color: "var(--deckify-accent, #1DB954)" }}
        onClick={onResume}
      >
        Resume Bookmark
      </DialogButton>
      <DialogButton
        onGamepadFocus={() => undefined}
        onGamepadBlur={() => undefined}
        style={{ minWidth: "auto", padding: "6px 12px", fontSize: 12 }}
        onClick={onDismiss}
      >
        Dismiss
      </DialogButton>
    </Focusable>
  </div>
);
}

export function renderResilienceSettingsCard({ t, status, localSettings, resilienceStatus, setLiveResilienceStatus, updateSetting, showToast, refreshStatus }: {
  t: ReturnType<typeof useTranslation>["t"];
  status: StatusResponse | null;
  localSettings: SettingsMap;
  resilienceStatus: ResilienceStatusInfo | null;
  setLiveResilienceStatus: React.Dispatch<React.SetStateAction<ResilienceStatusInfo | null>>;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const neverExpires = readBoolSetting(localSettings, rs, "resilience_bookmark_never_expires", false);
  const isOneventLive = Boolean(resilienceStatus?.onevent_healthy) && resilienceStatus?.polling_mode === "onevent";
  const badgeStyle: CSSProperties = isOneventLive ? { color: "var(--deckify-accent, #1DB954)" } : { opacity: 0.7 };
  const heldBookmark = resilienceStatus?.held_bookmark ?? null;
  const heldReasonLabel = resilienceStatus?.held_reason === "remote_active" ? "Yielded to another active device" : "Bookmark expired";
  const clearHeld = () => setLiveResilienceStatus((prev) => (prev ? { ...prev, held_bookmark: null, held_reason: null } : prev));
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>Playback Resilience</h3>
        <span style={{ fontSize: 12, fontWeight: 700, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", ...badgeStyle }}>
          {isOneventLive ? "--onevent Live (20s poll)" : "Fallback Poll (3s)"}
        </span>
      </div>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <ToggleField label={t("settings.autoResumeWake")} description="Automatically restore active playback after Steam Deck sleep or Wi-Fi recovery." checked={readBoolSetting(localSettings, rs, "resilience_auto_resume", true)} onChange={(v: boolean) => { void updateSetting("resilience_auto_resume", v); showToast(v ? "Auto-resume enabled" : "Auto-resume disabled"); }} />
        <ToggleField label="Never Expire Bookmark" description="Keep saved session bookmarks indefinitely regardless of how long the Deck slept." checked={neverExpires} onChange={(v: boolean) => void updateSetting("resilience_bookmark_never_expires", v)} />
        {!neverExpires && renderMetaSlider({ label: "Bookmark Expiry (Hours)", metaKey: "playback.resilience_bookmark_expiry_hours", fallback: [1, 24, 1, 12], localSettings: localSettings, remoteSettings: rs, settingKey: "resilience_bookmark_expiry_hours", updateSetting: updateSetting })}
        <ToggleField label="Restore Toast Notifications" description="Show a brief notification when Deckify automatically resumes a saved session." checked={readBoolSetting(localSettings, rs, "resilience_toast_enabled", true)} onChange={(v: boolean) => void updateSetting("resilience_toast_enabled", v)} />
        <ToggleField label="Prompt Held Bookmark in QAM" description="Show a compact Resume Bookmark button in the Quick Access Menu when a bookmark is held." checked={readBoolSetting(localSettings, rs, "resilience_prompt_held_enabled", true)} onChange={(v: boolean) => void updateSetting("resilience_prompt_held_enabled", v)} />
      </Focusable>
      {heldBookmark && renderHeldBookmarkBanner({ bookmark: heldBookmark, reasonLabel: heldReasonLabel, onResume: async () => {
            const res = await rpcClient.restoreBookmark();
            if (res?.ok) { clearHeld(); showToast("Bookmark restored"); refreshStatus(); }
            else showToast(res?.error || "Failed to restore bookmark");
          }, onDismiss: async () => { await rpcClient.dismissBookmark(); clearHeld(); showToast("Bookmark dismissed"); refreshStatus(); } })}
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

export function formatSleepRemaining(activeTimer: StatusResponse["sleep_timer"]): string {
  if (activeTimer?.fading) return "Fading out...";
  return `Remaining: ${Math.ceil((activeTimer?.remaining_seconds || 0) / 60)} min`;
}

// Power-off preference applied to the next timer the user explicitly starts (no timer active).
let pendingSleepShutdownPref = false;
export const __resetPendingSleepShutdownPref = (): void => { pendingSleepShutdownPref = false; };

export function renderSleepTimerSettingsCard({ status, localSettings, updateSetting, showToast, refreshStatus }: {
  status: StatusResponse | null;
  localSettings: SettingsMap;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const fadeEnabled = readBoolSetting(localSettings, rs, "sleep_timer_fade_enabled", true);
  const shutdownOnFinish = status?.sleep_timer?.active ? Boolean(status.sleep_timer.shutdown_on_finish) : pendingSleepShutdownPref;
  const activeTimer = status?.sleep_timer;
  return (
    <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>
        <FaClock /> Backend Sleep Timer
      </h3>
      <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>
        Timer runs reliably in Python background even if Steam Deck goes into sleep/standby.
        {activeTimer?.active && <b style={{ color: "var(--deckify-accent, #1DB954)", marginLeft: 6 }}>{formatSleepRemaining(activeTimer)}</b>}
      </p>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, marginBottom: 10 }}>
        {[15, 30, 45, 60].map((mins) => (
          <InteractiveRow key={mins} onClick={async () => { await rpcClient.setSleepTimer(mins, shutdownOnFinish, false); showToast(`Sleep timer set to ${mins} minutes`); refreshStatus(); }} style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}>
            {mins}m
          </InteractiveRow>
        ))}
        <InteractiveRow onClick={async () => { await rpcClient.setSleepTimer(null, shutdownOnFinish, true); showToast("Sleep timer: End of track"); refreshStatus(); }} style={{ padding: "8px 12px", fontSize: 11, fontWeight: 700 }}>End of Track</InteractiveRow>
        <InteractiveRow onClick={async () => { await rpcClient.setSleepTimer(null, false, false); showToast("Sleep timer cancelled"); refreshStatus(); }} style={{ padding: "8px 12px", fontSize: 12 }}>Off</InteractiveRow>
      </Focusable>
      <InteractiveRow
        onClick={async () => {
          const nextShutdown = !shutdownOnFinish;
          if (activeTimer?.active) {
            // Preserve end_of_track; never wipe it or invent a new duration.
            const eot = Boolean(activeTimer.end_of_track);
            const remaining = eot ? null : Math.max(1, Math.ceil((activeTimer.remaining_seconds || 0) / 60));
            await rpcClient.setSleepTimer(remaining, nextShutdown, eot);
          } else {
            // No active timer: remember the preference only; never start a hidden timer.
            pendingSleepShutdownPref = nextShutdown;
          }
          showToast(!shutdownOnFinish ? "Power off Deck enabled" : "Power off Deck disabled");
          refreshStatus();
        }}
        active={shutdownOnFinish}
        style={{ justifyContent: "space-between", marginTop: 8 }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <FaPowerOff color={shutdownOnFinish ? "var(--deckify-accent, #1DB954)" : "#888"} />
          <span style={{ fontSize: 13, fontWeight: 600 }}>Power off Steam Deck when timer finishes</span>
        </div>
        <span style={{ fontSize: 12, fontWeight: 700, color: shutdownOnFinish ? "var(--deckify-accent, #1DB954)" : "#888" }}>{shutdownOnFinish ? "ON" : "OFF"}</span>
      </InteractiveRow>
      <div style={{ marginTop: 10 }}>
        <ToggleField label="Gentle Fade Out" description="Smoothly fade playback volume to 0% before pausing" checked={fadeEnabled} onChange={async (val: boolean) => { await updateSetting("sleep_timer_fade_enabled", val); showToast(val ? "Gentle fade out enabled" : "Gentle fade out disabled"); }} />
        {fadeEnabled && renderMetaSlider({ label: "Fade Out Duration (Seconds)", metaKey: "playback.sleep_timer_fade_duration", fallback: [5, 120, 5, 30], localSettings: localSettings, remoteSettings: rs, settingKey: "sleep_timer_fade_duration", updateSetting: updateSetting })}
      </div>
    </div>
  );
};

export function renderMetaSlider(props: {
  label: string;
  metaKey: string;
  fallback: [number, number, number, number];
  localSettings: SettingsMap;
  remoteSettings: SettingsMap | undefined;
  settingKey: string;
  tenths?: boolean;
  updateSetting: (key: string, value: unknown) => Promise<void>;
}) {
  const { label, metaKey, fallback, localSettings, remoteSettings, settingKey, tenths = false, updateSetting } = props;
  const b = sliderBounds(metaKey, fallback[0], fallback[1], fallback[2]);
  const def = Number(getSettingMeta(metaKey)?.default ?? fallback[3]);
  return (
    <SliderField
      label={label}
      min={b.min} max={b.max} step={b.step} showValue
      value={readNumSetting(localSettings, remoteSettings, settingKey, def)}
      onChange={async (val: number) => {
        const next = tenths ? Math.round(val * 10) / 10 : val;
        await updateSetting(settingKey, clampFromMeta(metaKey, next, !tenths));
      }}
    />
  );
}

export function renderBluetoothProfilesCard({
  profiles,
  audioSinks,
  onSaveCurrent,
  onDelete,
  onCalibrateProfile,
  showToast,
  t,
}: {
  profiles: BluetoothAudioProfile[];
  audioSinks: AudioSinkInfo[];
  onSaveCurrent: (sinkName: string, displayName: string) => Promise<void> | void;
  onDelete: (prefix: string) => Promise<void> | void;
  onCalibrateProfile: (profile: BluetoothAudioProfile) => void;
  showToast: (msg: string) => void;
  t?: ReturnType<typeof useTranslation>["t"];
}) {
  const tr = (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string, params?: Record<string, string | number>) =>
    t ? t(key, params) : fallback;
  const activeBtSink =
    audioSinks.find((s) => (s.is_active ?? s.is_default) && s.name.toLowerCase().includes("bluez")) ??
    audioSinks.find((s) => s.name.toLowerCase().includes("bluez")) ??
    null;

  return (
    <div data-testid="bt-profiles-card" style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: 0, display: "flex", alignItems: "center", gap: 8 }}>
          <FaBluetooth /> {tr("audioDsp.btProfilesTitle", "Bluetooth Audio Profiles")}
        </h3>
        <DialogButton
          data-testid="bt-profile-save-current"
          onGamepadFocus={() => undefined}
          onGamepadBlur={() => undefined}
          onClick={() => {
            if (!activeBtSink) {
              showToast(tr("audioDsp.btProfilesNoBtSink", "No active Bluetooth audio sink detected"));
              return;
            }
            void onSaveCurrent(activeBtSink.name, activeBtSink.description || activeBtSink.name);
          }}
          style={{ width: "auto", minWidth: "auto", minHeight: 36, padding: "6px 12px", fontSize: 12, fontWeight: 700 }}
        >
          {tr("audioDsp.btProfilesSaveCurrent", "Save current BT device as profile")}
        </DialogButton>
      </div>
      {profiles.length === 0 ? (
        <div style={{ fontSize: 12, opacity: 0.65, lineHeight: 1.5 }}>
          {tr(
            "audioDsp.btProfilesEmpty",
            "No saved Bluetooth audio profiles yet. Connect headphones or a speaker and save it above.",
          )}
        </div>
      ) : (
        <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          {profiles.map((profile) => {
            const label = profile.display_name || profile.prefix;
            return (
              <div
                key={profile.prefix}
                data-testid={`bt-profile-row-${profile.prefix}`}
                style={{
                  padding: "10px 12px",
                  borderRadius: 8,
                  background: "rgba(255,255,255,0.03)",
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  gap: 8,
                  flexWrap: "wrap",
                }}
              >
                <div style={{ minWidth: 0, flex: "1 1 180px" }}>
                  <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {label}
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.65, display: "flex", gap: 8, flexWrap: "wrap", marginTop: 2 }}>
                    <span>{profile.prefix}</span>
                    {profile.target_volume != null && (
                      <span>
                        {tr("audioDsp.btProfilesTargetVolume", `Volume ${profile.target_volume}%`, { vol: profile.target_volume })}
                      </span>
                    )}
                    {profile.eq_preamp_db != null && (
                      <span>
                        {tr("audioDsp.btProfilesPreampOverride", `Preamp ${profile.eq_preamp_db.toFixed(1)} dB`, { db: profile.eq_preamp_db.toFixed(1) })}
                      </span>
                    )}
                    {profile.latency_offset_ms != null && (
                      <span>{`${profile.latency_offset_ms >= 0 ? "+" : ""}${profile.latency_offset_ms} ms`}</span>
                    )}
                  </div>
                </div>
                <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, flexShrink: 0 }}>
                  <DialogButton
                    data-testid={`bt-profile-calibrate-${profile.prefix}`}
                    onGamepadFocus={() => undefined}
                    onGamepadBlur={() => undefined}
                    onClick={() => onCalibrateProfile(profile)}
                    style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "4px 10px", fontSize: 12, fontWeight: 700 }}
                  >
                    {tr("audioDsp.btProfilesCalibrateLatency", "Calibrate Latency")}
                  </DialogButton>
                  <DialogButton
                    data-testid={`bt-profile-delete-${profile.prefix}`}
                    onGamepadFocus={() => undefined}
                    onGamepadBlur={() => undefined}
                    onClick={() => void onDelete(profile.prefix)}
                    style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "4px 10px", fontSize: 12, fontWeight: 700 }}
                  >
                    {tr("audioDsp.btProfilesDelete", "Delete")}
                  </DialogButton>
                </Focusable>
              </div>
            );
          })}
        </Focusable>
      )}
    </div>
  );
}

export function renderSmartDuckingCard({
  status,
  localSettings,
  updateSetting,
  showToast,
  t,
}: {
  status: StatusResponse | null;
  localSettings: SettingsMap;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  showToast: (msg: string) => void;
  t?: ReturnType<typeof useTranslation>["t"];
}) {
  const rs = status?.settings as SettingsMap | undefined;
  const tr = (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string) =>
    t ? t(key) : fallback;
  const autoMuteOverlay = readBoolSetting(localSettings, rs, "auto_mute_on_overlay", false);
  const autoMuteAction = readStrSetting(localSettings, rs, "auto_mute_action", "fade_mute");
  const cutsceneEnabled = readBoolSetting(localSettings, rs, "cutscene_auto_pause_enabled", false);
  const cutsceneAction = readStrSetting(localSettings, rs, "cutscene_action", "duck");
  const cutsceneThresholdDb = readNumSetting(localSettings, rs, "cutscene_threshold_db", -24);
  const cutsceneHoldMs = readNumSetting(localSettings, rs, "cutscene_hold_ms", 1500);
  const cutsceneResumeMs = readNumSetting(localSettings, rs, "cutscene_resume_ms", 3000);
  const cutsceneDuckPct = readNumSetting(localSettings, rs, "cutscene_duck_pct", 80);

  return (
    <div data-testid="smart-ducking-card" style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 10 }}>
        {tr("audioDsp.overlayAutoMuteTitle", "Overlay Auto-Mute")}
      </h3>
      <div data-testid="overlay-auto-mute-toggle">
        {renderToggleRowBadge({
          active: autoMuteOverlay,
          label: tr("audioDsp.overlayAutoMuteToggle", "Auto-mute music when Steam Overlay opens"),
          marginBottom: autoMuteOverlay ? 10 : 14,
          onClick: async () => {
            await updateSetting("auto_mute_on_overlay", !autoMuteOverlay);
            showToast(!autoMuteOverlay ? "Overlay auto-mute enabled" : "Overlay auto-mute disabled");
          },
        })}
      </div>
      {autoMuteOverlay && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.8, marginBottom: 6 }}>
            {tr("audioDsp.overlayAutoMuteActionLabel", "Overlay Action")}
          </div>
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
            {[
              { id: "fade_mute", label: tr("audioDsp.overlayAutoMuteFade", "Fade to Mute") },
              { id: "pause", label: tr("audioDsp.overlayAutoMutePause", "Pause / Resume") },
            ].map((opt) => (
              <InteractiveRow
                key={opt.id}
                active={autoMuteAction === opt.id}
                onClick={() => void updateSetting("auto_mute_action", opt.id)}
                style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}
              >
                {opt.label}
              </InteractiveRow>
            ))}
          </Focusable>
        </div>
      )}

      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 10 }}>
        {tr("audioDsp.cutsceneTitle", "Cutscene Auto-Pause")}
      </h3>
      <div data-testid="cutscene-auto-pause-toggle">
        {renderToggleRowBadge({
          active: cutsceneEnabled,
          label: tr("audioDsp.cutsceneEnabledToggle", "Auto-pause or duck music during cutscenes"),
          marginBottom: cutsceneEnabled ? 10 : 0,
          onClick: async () => {
            await updateSetting("cutscene_auto_pause_enabled", !cutsceneEnabled);
            showToast(!cutsceneEnabled ? "Cutscene auto-pause enabled" : "Cutscene auto-pause disabled");
          },
        })}
      </div>
      {cutsceneEnabled && (
        <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
          <div>
            <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.8, marginBottom: 6 }}>
              {tr("audioDsp.cutsceneActionLabel", "Cutscene Action")}
            </div>
            <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
              {[
                { id: "pause", label: tr("audioDsp.cutsceneActionPause", "Pause") },
                { id: "duck", label: tr("audioDsp.cutsceneActionDuck", "Strong Duck") },
              ].map((opt) => (
                <InteractiveRow
                  key={opt.id}
                  active={cutsceneAction === opt.id}
                  onClick={() => void updateSetting("cutscene_action", opt.id)}
                  style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}
                >
                  {opt.label}
                </InteractiveRow>
              ))}
            </Focusable>
          </div>
          <SliderField
            label={tr("audioDsp.cutsceneThresholdLabel", "Dialogue Threshold (dB)")}
            min={-48}
            max={-6}
            step={1}
            showValue
            value={cutsceneThresholdDb}
            onChange={(val: number) => void updateSetting("cutscene_threshold_db", Math.min(-6, Math.max(-48, Math.round(val))))}
          />
          <SliderField
            label={tr("audioDsp.cutsceneHoldMsLabel", "Hold Duration (ms)")}
            min={500}
            max={5000}
            step={100}
            showValue
            value={cutsceneHoldMs}
            onChange={(val: number) => void updateSetting("cutscene_hold_ms", Math.min(5000, Math.max(500, Math.round(val))))}
          />
          <SliderField
            label={tr("audioDsp.cutsceneResumeMsLabel", "Auto-Resume Quiet Window (ms)")}
            min={1000}
            max={10000}
            step={250}
            showValue
            value={cutsceneResumeMs}
            onChange={(val: number) => void updateSetting("cutscene_resume_ms", Math.min(10000, Math.max(1000, Math.round(val))))}
          />
          {cutsceneAction === "duck" && (
            <SliderField
              label={tr("audioDsp.cutsceneDuckPctLabel", "Duck Attenuation (%)")}
              min={50}
              max={95}
              step={5}
              showValue
              value={cutsceneDuckPct}
              onChange={(val: number) => void updateSetting("cutscene_duck_pct", Math.min(95, Math.max(50, Math.round(val))))}
            />
          )}
        </div>
      )}
    </div>
  );
}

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
      <DialogButton
        data-testid="latency-calibration-launch-btn"
        onGamepadFocus={() => undefined}
        onGamepadBlur={() => undefined}
        onClick={onLaunch}
        style={{ width: "auto", minWidth: "auto", minHeight: 40, padding: "8px 14px", fontSize: 12, fontWeight: 700 }}
      >
        {tr("audioDsp.latencyLaunchBtn", "Calibrate A/V Latency")}
      </DialogButton>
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
      {renderToggleRowBadge({ active: autoDucking, label: "Game Audio Ducking", marginBottom: autoDucking ? 14 : 0, onClick: async () => { await rpcClient.setSetting("auto_ducking", !autoDucking); showToast(!autoDucking ? "Audio Ducking enabled" : "Audio Ducking disabled"); refreshStatus(); } })}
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
          {renderToggleRowBadge({ active: voiceDucking, label: "Voice Chat Ducking (Discord / Steam Voice)", onClick: async () => { await rpcClient.setSetting("voice_ducking_enabled", !voiceDucking); showToast(!voiceDucking ? "Voice Chat Ducking enabled" : "Voice Chat Ducking disabled"); refreshStatus(); } })}
          {voiceDucking && renderMetaSlider({ label: "Silence Hold Delay (s)", metaKey: "audio.voice_ducking_hold_delay", fallback: [0.5, 3.0, 0.1, 1.2], tenths: true, localSettings: localSettings, remoteSettings: rs, settingKey: "voice_ducking_hold_delay", updateSetting: updateSetting })}
        </div>
      )}
    </div>
  );
};

export function renderUiLanguageCard({ t, currentUiLang, updateSetting }: {
  t: ReturnType<typeof useTranslation>["t"];
  currentUiLang: UiLanguageSetting;
  updateSetting: (key: string, value: unknown) => Promise<void>;
}) {
  const uiLanguageOptions = [
    { data: "auto", label: t("settings.uiLanguageAuto") },
    ...SUPPORTED_LOCALES.map((loc) => ({ data: loc, label: LOCALE_LABELS[loc] ?? loc })),
  ];
  return (
    <div data-testid="ui-language-section" style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "var(--deckify-surface, rgba(255,255,255,0.04))" }}>
      <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>{t("settings.uiLanguage")}</h3>
      <p style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 10 }}>{t("settings.uiLanguageDesc")}</p>
      <DropdownItem
        data-testid="ui-language-dropdown"
        label={t("settings.uiLanguage")}
        rgOptions={uiLanguageOptions}
        selectedOption={currentUiLang}
        onChange={(opt: { data: string }) => { const nextLang = opt.data as UiLanguageSetting; setUiLanguage(nextLang); void updateSetting("ui_language", nextLang); }}
      />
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
      <DialogButton
        onGamepadFocus={() => undefined}
        onGamepadBlur={() => undefined}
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
      </DialogButton>
    </div>
  );
};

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
        {(Object.keys(DEFAULT_NOTIFICATION_CHANNELS) as NotificationEventType[]).map((eventType) => {
          const rawPrefs = (localSettings.notification_channels ?? rs?.notification_channels) as Partial<Record<NotificationEventType, NotificationChannel>> | undefined;
          const activeChannel: NotificationChannel = rawPrefs?.[eventType] ?? DEFAULT_NOTIFICATION_CHANNELS[eventType];
          const options: Array<{ value: NotificationChannel; label: string }> = [
            { value: "silent_banner", label: "Banner" },
            { value: "toast", label: "Toast" },
            { value: "off", label: "Off" },
          ];
          return (
            <div key={eventType} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
              <span style={{ fontSize: 11, opacity: 0.9, flex: 1 }}>{NOTIFICATION_EVENT_LABELS[eventType]}</span>
              <Focusable flow-children="horizontal" style={{ display: "flex", gap: 4 }}>
                {options.map((opt) => (
                  <InteractiveRow
                    key={opt.value}
                    active={activeChannel === opt.value}
                    onClick={async () => {
                      const nextPrefs = { ...(rawPrefs ?? {}), [eventType]: opt.value };
                      setNotificationChannel(eventType, opt.value);
                      await updateSetting("notification_channels", nextPrefs);
                      showToast(`${NOTIFICATION_EVENT_LABELS[eventType]}: ${opt.label}`);
                    }}
                    style={{ fontSize: 10, fontWeight: 700, padding: "4px 8px" }}
                  >
                    {opt.label}
                  </InteractiveRow>
                ))}
              </Focusable>
            </div>
          );
        })}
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

export function useDeprecationWarnings(isDevMode: boolean) {
  const [warnings, setWarnings] = useState<Array<{ category: string; key: string; replacement?: string; message?: string }>>([]);
  useEffect(() => {
    if (!isDevMode) { setWarnings([]); return; }
    let cancelled = false;
    rpcClient.getDeprecationWarnings()
      .then((res) => { if (!cancelled && res?.ok && Array.isArray(res.warnings)) setWarnings(res.warnings); })
      .catch((err) => { console.debug("[SettingsTab] Failed to fetch deprecation warnings:", err); });
    return () => { cancelled = true; };
  }, [isDevMode]);
  return warnings;
}

export function useSettingsTabController(props: SettingsTabProps) {
  const { status, ecoStatus, refreshStatus, showToast, featureStatuses, onFeatureToggled } = props;
  const { featureStatuses: effectiveFeatureStatuses, setFeatureStatuses: setEffectiveFeatureStatuses } = useFeatureStatuses(featureStatuses);
  const [audioSinks, setAudioSinks] = useState<AudioSinkInfo[]>([]);
  const [btProfiles, setBtProfiles] = useState<BluetoothAudioProfile[]>([]);
  const [officialClientStatus, setOfficialClientStatus] = useState<{ running: boolean; logged_in: boolean } | null>(null);
  const [localSettings, setLocalSettings] = useState<SettingsMap>(() => (status?.settings as unknown as SettingsMap) || {});
  const [liveResilienceStatus, setLiveResilienceStatus] = useState<ResilienceStatusInfo | null>(() => status?.resilience_status ?? null);
  const [liveMprisStatus, setLiveMprisStatus] = useState<MprisStatusInfo | null>(() => status?.mpris_status ?? null);
  const [liveEcoStatus, setLiveEcoStatus] = useState<EcoStatusInfo | null>(() => ecoStatus ?? status?.eco_status ?? null);
  const [liveGameOverride, setLiveGameOverride] = useState<ActiveGameOverrideInfo | null>(() => status?.active_game_override ?? null);
  const [showResetStatsModal, setShowResetStatsModal] = useState(false);
  const [resettingStats, setResettingStats] = useState(false);
  const [steamMenuPos, setSteamMenuPos] = useState<number>(() => {
    try { const saved = localStorage.getItem("DECKIFY_MENU_POSITION"); return saved ? parseInt(saved, 10) : 5; }
    catch { return 5; }
  });

  const loadAudioSinks = useCallback(async () => {
    try { const res = await rpcClient.getAudioSinks(); if (res.ok && res.sinks) setAudioSinks(res.sinks); }
    catch (err) { console.debug("[SettingsTab] Failed to load audio sinks:", err); }
  }, []);
  const loadBtProfiles = useCallback(async () => {
    try {
      const res = await rpcClient.getBtAudioProfiles();
      if (res && res.ok !== false && Array.isArray(res.profiles)) {
        setBtProfiles(res.profiles as BluetoothAudioProfile[]);
      }
    } catch (err) {
      console.debug("[SettingsTab] Failed to load BT audio profiles:", err);
    }
  }, []);
  const checkOfficialClient = useCallback(async () => {
    try { const res = await rpcClient.getSpotifyClientAuthStatus(); if (res.ok) setOfficialClientStatus({ running: Boolean(res.running), logged_in: Boolean(res.logged_in) }); }
    catch (err) { console.debug("[SettingsTab] Failed to check official client:", err); }
  }, []);

  useEffect(() => { void loadAudioSinks(); void loadBtProfiles(); void checkOfficialClient(); }, [loadAudioSinks, loadBtProfiles, checkOfficialClient]);
  const eq = useSettingsEqState(status, showToast, refreshStatus);
  const { syncFromSettings } = eq;
  useEffect(() => {
    if (status?.settings) { setLocalSettings((prev) => ({ ...prev, ...(status.settings as unknown as SettingsMap) })); syncFromSettings(status.settings as unknown as SettingsMap); }
  }, [status?.settings, syncFromSettings]);
  useEffect(() => { if (status?.resilience_status !== undefined) setLiveResilienceStatus(status.resilience_status ?? null); }, [status?.resilience_status]);
  useEffect(() => { if (status?.mpris_status !== undefined) setLiveMprisStatus(status.mpris_status ?? null); }, [status?.mpris_status]);
  useEffect(() => { if (status?.active_game_override !== undefined) setLiveGameOverride(status.active_game_override ?? null); }, [status?.active_game_override]);
  useEffect(() => { const n = ecoStatus ?? status?.eco_status; if (n !== undefined) setLiveEcoStatus(n ?? null); }, [ecoStatus, status?.eco_status]);
  useSettingsEventListeners({ refreshStatus, loadAudioSinks, setLocalSettings, setLiveResilienceStatus, setLiveMprisStatus, setLiveGameOverride, setLiveEcoStatus });

  const handleToggleFeature = useCallback(async (featureId: string, enabled: boolean) => {
    try {
      const res = await rpcClient.setFeatureEnabled(featureId, enabled);
      if (res && res.ok === false) { showToast(res.error || `Failed to toggle ${featureId}`); return; }
      let nextStatuses: FeatureStatus[] = [];
      try { nextStatuses = normalizeFeatureStatuses(await rpcClient.getFeatureStatuses()); } catch { nextStatuses = []; }
      if (nextStatuses.length === 0) {
        nextStatuses = effectiveFeatureStatuses.map((item) => item.feature_id === featureId ? { ...item, ...(res?.status ?? {}), enabled, quarantined: enabled ? false : item.quarantined } : item);
      }
      setEffectiveFeatureStatuses(nextStatuses);
      onFeatureToggled?.(nextStatuses);
    } catch { showToast(`Failed to toggle ${featureId}`); }
  }, [effectiveFeatureStatuses, onFeatureToggled, setEffectiveFeatureStatuses, showToast]);

  const updateSetting = useCallback(async (key: string, value: unknown) => {
    const previous = localSettings[key] ?? (status?.settings as SettingsMap | undefined)?.[key];
    setLocalSettings((prev) => ({ ...prev, [key]: value }));
    try {
      const res = await rpcClient.setSetting(key, value);
      if (res && res.ok === false) { setLocalSettings((prev) => ({ ...prev, [key]: previous })); showToast("Failed to save setting — please try again."); return; }
      refreshStatus();
    } catch { setLocalSettings((prev) => ({ ...prev, [key]: previous })); showToast("Failed to save setting — please try again."); }
  }, [localSettings, refreshStatus, showToast, status?.settings]);

  const handlePhase21Setting = useCallback(async (key: string, value: unknown) => {
    setLocalSettings((prev) => ({ ...prev, [key]: value }));
    try {
      const res = await rpcClient.setSetting(key, value);
      if (res && res.ok === false) { showToast("Failed to save setting — please try again."); return; }
      refreshStatus();
    } catch { showToast("Failed to save setting — please try again."); }
  }, [refreshStatus, showToast]);

  const isDevMode = Boolean((import.meta as unknown as { env?: Record<string, unknown> })?.env?.DEV) || localSettings.dev_mode === true || (status?.settings as SettingsMap | undefined)?.dev_mode === true;
  const deprecationWarnings = useDeprecationWarnings(isDevMode);

  const handleSaveCurrentBtProfile = useCallback(async (sinkName: string, displayName: string) => {
    try {
      const res = await rpcClient.saveCurrentBtDeviceProfile(sinkName, displayName);
      if (res && res.ok !== false) {
        showToast(`Saved Bluetooth profile: ${displayName}`);
        await loadBtProfiles();
      } else {
        showToast("Failed to save Bluetooth profile");
      }
    } catch {
      showToast("Failed to save Bluetooth profile");
    }
  }, [loadBtProfiles, showToast]);

  const handleDeleteBtProfile = useCallback(async (prefix: string) => {
    try {
      const res = await rpcClient.deleteBtAudioProfile(prefix);
      if (res && res.ok !== false) {
        showToast(`Deleted Bluetooth profile: ${prefix}`);
        await loadBtProfiles();
      } else {
        showToast("Failed to delete Bluetooth profile");
      }
    } catch {
      showToast("Failed to delete Bluetooth profile");
    }
  }, [loadBtProfiles, showToast]);

  return {
    effectiveFeatureStatuses, audioSinks, btProfiles, loadBtProfiles, handleSaveCurrentBtProfile, handleDeleteBtProfile,
    officialClientStatus, localSettings, setLocalSettings,
    deprecationWarnings, isDevMode, liveResilienceStatus, setLiveResilienceStatus, liveMprisStatus,
    liveEcoStatus, liveGameOverride, showResetStatsModal, setShowResetStatsModal, resettingStats, setResettingStats, steamMenuPos, setSteamMenuPos, loadAudioSinks, checkOfficialClient, eq,
    handleToggleFeature, updateSetting, handlePhase21Setting,
  };
}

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

export function firstDefined<T>(values: Array<T | undefined>, fallback: T): T {
  for (const v of values) {
    if (v !== undefined) return v;
  }
  return fallback;
}

export function resolveOfflineProps(props: SettingsTabProps, ls: SettingsMap, rs: SettingsMap | undefined) {
  const status = props.status;
  return {
    travelModeEnabled: Boolean(firstDefined([props.travelModeEnabled, ls.travel_mode_enabled, status?.travel_mode_enabled], false)),
    travelModeAutoEnabled: Boolean(firstDefined([props.travelModeAutoEnabled, ls.travel_mode_auto_enabled, rs?.travel_mode_auto_enabled], true)),
    travelModeShowWhenOnline: readBoolSetting(ls, rs, "travel_mode_show_when_online", false),
    offlineMinFreeGb: Number(firstDefined([props.offlineMinFreeGb, ls.offline_min_free_gb, rs?.offline_min_free_gb], 3.0)),
    offlineStoragePath: String(firstDefined([props.offlineStoragePath, ls.offline_storage_path, rs?.offline_storage_path], "~/.local/share/spotify")),
    cacheQuotaMb: readNumSetting(ls, rs, "cache_quota_mb", Number(getSettingMeta("features.cache_quota_mb")?.default ?? 500)),
  };
}

