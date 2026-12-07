import { FC, useState, useEffect, useCallback, useRef } from "react";
import { DialogButton, DropdownItem, Focusable, SliderField, TextField, ToggleField } from "@decky/ui";
import { callable, addEventListener, removeEventListener } from "@decky/api";
import { FaSlidersH, FaClock, FaPowerOff, FaPlug, FaBluetooth, FaPalette, FaLeaf, FaTrashAlt, FaWifi, FaHdd, FaTv } from "react-icons/fa";
import {
  AccentThemeMode,
  ActiveGameOverrideInfo,
  AudioBackend,
  AudioSinkInfo,
  ChordBindingsMap,
  EcoStatusInfo,
  EqualizerPreset,
  FeatureStatus,
  MprisStatusInfo,
  OfflineDownloadItem,
  OPTIONAL_FEATURE_LABELS,
  ResilienceStatusInfo,
  StatusResponse,
  SleepTimerStatus,
  TvAutoActivateMode,
  TvVisualizerStyle,
  isFeatureActive,
  normalizeFeatureStatuses,
} from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
import { syncThemeFromState } from "../../core/themeBus";
import { setUiLanguage, SUPPORTED_LOCALES, translate, type UiLanguageSetting, useTranslation } from "../../i18n";
import { CHORD_ACTIONS, DEFAULT_CHORD_BINDINGS } from "../../core/chords";
import { SETTINGS_META, type SettingFieldMeta } from "../../contracts/settingsMeta";
import { BackupManagerCard } from "./BackupManagerCard";
import { PrivacyDiagnosticsCard } from "./PrivacyDiagnosticsCard";
import { ChordBindingsCard } from "./ChordBindingsCard";
import { ResetStatsConfirmModal } from "../stats/StatsTab";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import {
  EQ_PRESET_CURVES,
  normalizeEqBands,
  renderEqBandFaders,
} from "../../shared/components/EqBandFaders";
import { EQ_PRESET_LABELS } from "../soundtracks/soundtrackUtils";

const LOCALE_LABELS: Record<string, string> = {
  en: "English",
  nl: "Nederlands",
  de: "Deutsch",
  fr: "Français",
  es: "Español",
  ja: "日本語",
  "zh-CN": "简体中文",
  ko: "한국어",
  "pt-BR": "Português (Brasil)",
};

const EQ_PRESET_ROWS: Array<Array<{ id: EqualizerPreset; label: string }>> = [
  [
    { id: "flat", label: "Flat" },
    { id: "bass", label: "Bass Boost" },
    { id: "vocal", label: "Vocal Clarity" },
    { id: "gaming", label: "Gaming Balance" },
  ],
  [
    { id: "deck_speakers", label: "Deck Speakers" },
    { id: "late_night", label: "Late Night" },
    { id: "custom", label: "Custom" },
  ],
];

const backendSetSetting = callable<[string, unknown], { ok: boolean; settings?: any; error?: string }>("set_setting");
const backendClearLyricsCache = callable<[], { ok: boolean; deleted?: number; error?: string }>("clear_lyrics_cache");
const backendSetEqBands = callable<[number[]], { ok: boolean; error?: string }>("set_eq_bands");
const backendGetAudioSinks = callable<[], { ok: boolean; sinks?: AudioSinkInfo[]; error?: string }>("get_audio_sinks");
const backendSetAudioSink = callable<[string], { ok: boolean; error?: string }>("set_audio_sink");
const backendGetSpotifyClientAuthStatus = callable<
  [],
  { ok: boolean; running: boolean; logged_in: boolean; auth_url?: string; error?: string }
>("get_spotify_client_auth_status");
const backendSetSleepTimer = callable<
  [number | null, boolean, boolean],
  { ok: boolean; sleep_timer?: SleepTimerStatus; error?: string }
>("set_sleep_timer");
const backendRestoreBookmark = callable<[], { ok: boolean; error?: string }>("restore_bookmark");
const backendDismissBookmark = callable<[], { ok: boolean }>("dismiss_bookmark");
const backendGetOfflineDownloadsList = callable<
  [],
  { ok: boolean; items?: OfflineDownloadItem[]; disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string }; error?: string }
>("get_offline_downloads_list");
const backendToggleOfflineDownload = callable<
  [string, boolean],
  { ok: boolean; success?: boolean; error?: string }
>("toggle_offline_download");
const backendRemoveAllOfflineDownloads = callable<
  [],
  { ok: boolean; success?: boolean; removed?: number; error?: string }
>("remove_all_offline_downloads");
const backendSetOfflineStoragePath = callable<
  [string],
  { ok: boolean; success?: boolean; path?: string; disk?: { free_gb?: number; min_free_gb?: number; allowed?: boolean; path?: string }; error?: string }
>("set_offline_storage_path");
const backendSetTravelMode = callable<
  [boolean, boolean?, (boolean | null)?],
  { ok: boolean; travel_mode_enabled?: boolean; travel_mode_manual?: boolean; travel_mode_auto_enabled?: boolean; error?: string }
>("set_travel_mode");
const backendGetFeatureStatuses = callable<
  [],
  FeatureStatus[] | { ok?: boolean; features?: FeatureStatus[] }
>("get_feature_statuses");
const backendSetFeatureEnabled = callable<
  [string, boolean],
  { ok: boolean; status?: FeatureStatus; error?: string }
>("set_feature_enabled");
const backendGetDeprecationWarnings = callable<
  [],
  { ok: boolean; count?: number; warnings?: Array<{ category: string; key: string; replacement?: string; message?: string }> }
>("get_deprecation_warnings");
const backendGetCacheUsage = callable<
  [],
  { ok: boolean; used_bytes?: number; used_mb?: number; quota_mb?: number; entry_count?: number; error?: string }
>("get_cache_usage");
const backendClearAllCache = callable<
  [],
  { ok: boolean; cleared_entries?: number; freed_bytes?: number; error?: string }
>("clear_all_cache");
const backendGetOfflineOutboxState = callable<
  [],
  {
    ok?: boolean;
    pending_count?: number;
    failed_count?: number;
    pending?: Array<{ id: number; mutation_type: string; target_uri: string; created_at: number }>;
    failed?: Array<{ id: number; mutation_type: string; target_uri: string; last_error?: string; http_status?: number }>;
  }
>("get_offline_outbox_state");
const backendReplayOfflineMutations = callable<
  [],
  { ok: boolean; replayed?: number; failed?: number; skipped?: number; remaining_pending?: number; error?: string }
>("replay_offline_mutations");
const backendClearOfflineOutbox = callable<
  [(string | null)?],
  { ok: boolean; cleared?: number; error?: string }
>("clear_offline_outbox");
const backendDismissFailedOutboxItems = callable<
  [],
  { ok: boolean; dismissed?: number; error?: string }
>("dismiss_failed_outbox_items");

function getSettingMeta(key: string): SettingFieldMeta | undefined {
  return SETTINGS_META[key];
}

function clampFromMeta(key: string, val: number, round = true): number {
  const meta = SETTINGS_META[key];
  const min = meta?.min ?? val;
  const max = meta?.max ?? val;
  const numeric = round ? Math.round(val) : val;
  return Math.min(max, Math.max(min, numeric));
}

function buildFullChordBindings(
  next: ChordBindingsMap,
  fallback: ChordBindingsMap
): ChordBindingsMap {
  const full: ChordBindingsMap = {};
  for (const action of CHORD_ACTIONS) {
    const candidate = next[action.id] ?? fallback[action.id] ?? DEFAULT_CHORD_BINDINGS[action.id];
    full[action.id] = Array.isArray(candidate)
      ? [...candidate]
      : [...DEFAULT_CHORD_BINDINGS[action.id]];
  }
  return full;
}

const ACCENT_THEME_OPTIONS: Array<{ id: AccentThemeMode; label: string; dotColor: string }> = [
  { id: "spotify_green", label: "Classic Spotify Green", dotColor: "#1DB954" },
  { id: "dynamic_album", label: "Dynamic Album Glow", dotColor: "var(--deckify-accent, #1DB954)" },
  { id: "steamos_blue", label: "SteamOS Deck Blue", dotColor: "#1A9FFF" },
];

function renderAccentThemeCard(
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

function getEcoBadgeInfo(ecoStatus: EcoStatusInfo | null): {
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

function renderEcoModeCard({
  ecoStatus,
  ecoEnabled,
  timeoutMinutes,
  sleepSpotifyClient,
  onUpdateSetting,
}: EcoModeCardProps) {
  const badge = getEcoBadgeInfo(ecoStatus);
  return (
    <div style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
          <FaLeaf /> {translate("settings.ecoMode")}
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
          label={translate("settings.enableEcoMode")}
          description="Suspend non-essential animations during gameplay on battery and sleep idle paused engines."
          checked={ecoEnabled}
          onChange={(v: boolean) => onUpdateSetting("eco_mode_enabled", v)}
        />
        <SliderField
          label={translate("settings.inactivitySleep")}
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
          label={translate("settings.sleepOfficialClient")}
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

const TV_AUTO_ACTIVATE_OPTIONS: Array<{ id: TvAutoActivateMode; label: string; testId: string }> = [
  { id: "off", label: "Manual Only", testId: "tv-auto-off-btn" },
  { id: "on_open", label: "Auto on Docked Open", testId: "tv-auto-on-open-btn" },
  { id: "live_hotplug", label: "Live Dock Hotplug", testId: "tv-auto-hotplug-btn" },
];

const TV_VISUALIZER_STYLE_OPTIONS: Array<{ id: TvVisualizerStyle; label: string; testId: string }> = [
  { id: "left_bars", label: "Left Bars", testId: "tv-style-left-bars-btn" },
  { id: "bottom_strip", label: "Bottom Strip", testId: "tv-style-bottom-strip-btn" },
  { id: "mirrored_bars", label: "Mirrored Bars", testId: "tv-style-mirrored-bars-btn" },
];

const TvSettingsCard: FC<TvSettingsCardProps> = ({
  autoActivateMode,
  visualizerEnabled,
  visualizerStyle,
  burnInGuardEnabled,
  tvConnected,
  hardwareLabel,
  onUpdateSetting,
}) => {
  const pillStyle = (active: boolean) => ({
    ...COMPACT_BTN_STYLE,
    padding: "6px 12px",
    borderRadius: 8,
    fontSize: 12,
    fontWeight: 700,
    background: active ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.08)",
    color: active ? "#000000" : "#FFFFFF",
  });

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
            fontSize: 12,
            fontWeight: 700,
            padding: "4px 8px",
            borderRadius: 6,
            background: tvConnected ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255,255,255,0.08)",
            border: tvConnected ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.45)" : "1px solid rgba(255,255,255,0.12)",
            color: tvConnected ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.7)",
            flexShrink: 0,
          }}
        >
          {tvConnected ? (hardwareLabel || "TV / Dock Connected") : "Handheld / Internal"}
        </span>
      </div>
      <p style={{ fontSize: 14, opacity: 0.72, margin: "0 0 12px 0", lineHeight: 1.5 }}>
        Configure 10-foot living-room Split-View auto-activation, PipeWire 16-band spectrum visualizer, and OLED burn-in protection.
      </p>
      <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 10 }}>
        <div>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>TV Auto-Activation</div>
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {TV_AUTO_ACTIVATE_OPTIONS.map((opt) => (
              <DialogButton
                key={opt.id}
                data-testid={opt.testId}
                onClick={() => onUpdateSetting("tv_auto_activate_mode", opt.id)}
                style={pillStyle(autoActivateMode === opt.id)}
              >
                {opt.label}
              </DialogButton>
            ))}
          </Focusable>
        </div>

        <ToggleField
          label={translate("settings.enableSpectrumVisualizer")}
          description="Stream real-time PipeWire audio spectrum bars in TV Split-View."
          checked={visualizerEnabled}
          onChange={(v: boolean) => onUpdateSetting("tv_visualizer_enabled", v)}
        />

        <div>
          <div style={{ fontSize: 13, fontWeight: 700, marginBottom: 6 }}>Visualizer Style</div>
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {TV_VISUALIZER_STYLE_OPTIONS.map((opt) => (
              <DialogButton
                key={opt.id}
                data-testid={opt.testId}
                disabled={!visualizerEnabled}
                onClick={() => onUpdateSetting("tv_visualizer_style", opt.id)}
                style={pillStyle(visualizerStyle === opt.id)}
              >
                {opt.label}
              </DialogButton>
            ))}
          </Focusable>
        </div>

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
}

const COMPACT_BTN_STYLE = { width: "auto", minWidth: "auto", flexShrink: 0 } as const;

export const BulkDeleteConfirmModal: FC<{
  count: number;
  isBusy: boolean;
  onCancel: () => void;
  onConfirm: () => void;
}> = ({ count, isBusy, onCancel, onConfirm }) => {
  const modalRef = useRef<HTMLDivElement | null>(null);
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
    if (typeof window !== "undefined") {
      window.addEventListener("keydown", onKeyDown, true);
    }
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) {
        cancelAnimationFrame(rafId);
      }
      if (typeof window !== "undefined") {
        window.removeEventListener("keydown", onKeyDown, true);
      }
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [onCancel]);

  return (
    <div
      ref={modalRef}
      data-testid="bulk-delete-confirm-modal"
      style={{
        position: "fixed",
        inset: 0,
        background: "rgba(0,0,0,0.85)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 200,
      }}
    >
      <Focusable
        flow-children="column"
        onCancelButton={() => onCancel()}
        {...({ vgp_oncancel: () => onCancel() } as Record<string, unknown>)}
        style={{
          background: "#1C1C1C",
          border: "1px solid rgba(255,255,255,0.15)",
          borderRadius: 14,
          padding: 24,
          width: 420,
          maxWidth: "90%",
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#FF5555" }}>
          Remove All Offline Downloads
        </h3>
        <p style={{ margin: 0, fontSize: 14, lineHeight: 1.5, opacity: 0.9 }}>
          {`Are you sure you want to remove all ${count} offline downloads? Cached audio will be deleted from this device.`}
        </p>
        <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
          <DialogButton
            data-testid="cancel-bulk-delete-btn"
            disabled={isBusy}
            onClick={() => onCancel()}
            style={COMPACT_BTN_STYLE}
          >
            Cancel
          </DialogButton>
          <DialogButton
            data-testid="confirm-bulk-delete-btn"
            disabled={isBusy}
            onClick={() => onConfirm()}
            style={{
              ...COMPACT_BTN_STYLE,
              background: "rgba(255, 85, 85, 0.2)",
              color: "#FF5555",
              border: "1px solid rgba(255, 85, 85, 0.5)",
            }}
          >
            {isBusy ? "Removing..." : "Remove All Offline Downloads"}
          </DialogButton>
        </Focusable>
      </Focusable>
    </div>
  );
};

function formatBytesMb(bytes?: number): string {
  if (!bytes || bytes <= 0) return "";
  const mb = bytes / (1024 * 1024);
  return mb >= 1024 ? `${(mb / 1024).toFixed(2)} GB` : `${mb.toFixed(0)} MB`;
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
  travelModeEnabled,
  travelModeAutoEnabled,
  travelModeShowWhenOnline,
  offlineMinFreeGb,
  offlineStoragePath,
  cacheQuotaMb = 500,
  onToggleTravelMode,
  onUpdateSetting,
  onReloadOfflineDownloads,
  showToast,
  refreshStatus,
}) => {
  const { t } = useTranslation();
  const [state, setState] = useState<{
    items: OfflineDownloadItem[];
    freeGb: number | null;
    loaded: boolean;
  }>({ items: [], freeGb: null, loaded: false });
  const [pathInput, setPathInput] = useState<string>(offlineStoragePath);
  const [isApplyingPath, setIsApplyingPath] = useState(false);
  const [showBulkDeleteModal, setShowBulkDeleteModal] = useState(false);
  const [isBulkDeleting, setIsBulkDeleting] = useState(false);
  const [cacheUsage, setCacheUsage] = useState<{ usedMb: number; quotaMb: number }>({
    usedMb: 0,
    quotaMb: cacheQuotaMb,
  });
  const [isClearingCache, setIsClearingCache] = useState(false);
  const [outboxState, setOutboxState] = useState<{
    pendingCount: number;
    failedCount: number;
    pending: Array<{ id: number; mutation_type: string; target_uri: string; created_at: number }>;
    failed: Array<{ id: number; mutation_type: string; target_uri: string; last_error?: string; http_status?: number }>;
  }>({ pendingCount: 0, failedCount: 0, pending: [], failed: [] });
  const [isSyncingOutbox, setIsSyncingOutbox] = useState(false);

  useEffect(() => {
    setPathInput(offlineStoragePath);
  }, [offlineStoragePath]);

  const loadDownloads = useCallback(async () => {
    try {
      const res = await backendGetOfflineDownloadsList();
      if (res?.ok) {
        setState({
          items: Array.isArray(res.items) ? res.items : [],
          freeGb: typeof res.disk?.free_gb === "number" ? res.disk.free_gb : null,
          loaded: true,
        });
      }
    } catch {}
  }, []);

  const loadCacheAndOutbox = useCallback(async () => {
    try {
      const usage = await backendGetCacheUsage();
      if (usage?.ok) {
        setCacheUsage({
          usedMb: Number(usage.used_mb ?? 0),
          quotaMb: Number(usage.quota_mb ?? cacheQuotaMb),
        });
      }
    } catch {}
    try {
      const outbox = await backendGetOfflineOutboxState();
      if (outbox) {
        setOutboxState({
          pendingCount: Number(outbox.pending_count ?? 0),
          failedCount: Number(outbox.failed_count ?? 0),
          pending: Array.isArray(outbox.pending) ? outbox.pending : [],
          failed: Array.isArray(outbox.failed) ? outbox.failed : [],
        });
      }
    } catch {}
  }, [cacheQuotaMb]);

  useEffect(() => {
    void loadDownloads();
    void loadCacheAndOutbox();
  }, [loadDownloads, loadCacheAndOutbox]);

  const handleClearAllCache = async () => {
    if (isClearingCache) return;
    setIsClearingCache(true);
    try {
      const res = await backendClearAllCache();
      if (res?.ok) {
        showToast(t("settings.clearCacheSuccess", { count: String(res.cleared_entries ?? 0) }));
        await loadCacheAndOutbox();
      } else {
        showToast(res?.error || "Failed to clear cache");
      }
    } catch {
      showToast("Failed to clear cache");
    } finally {
      setIsClearingCache(false);
    }
  };

  const handleSyncNowOutbox = async () => {
    if (isSyncingOutbox) return;
    setIsSyncingOutbox(true);
    try {
      const res = await backendReplayOfflineMutations();
      if (res?.ok) {
        showToast(`Synced ${res.replayed ?? 0} offline change(s)`);
      } else {
        showToast(res?.error || "Failed to sync offline queue");
      }
      await loadCacheAndOutbox();
      refreshStatus();
    } catch {
      showToast("Failed to sync offline queue");
    } finally {
      setIsSyncingOutbox(false);
    }
  };

  const handleClearOutbox = async () => {
    if (isSyncingOutbox) return;
    setIsSyncingOutbox(true);
    try {
      const res = await backendClearOfflineOutbox(null);
      if (res?.ok) {
        showToast(`Cleared ${res.cleared ?? 0} queued item(s)`);
      } else {
        showToast(res?.error || "Failed to clear offline queue");
      }
      await loadCacheAndOutbox();
    } catch {
      showToast("Failed to clear offline queue");
    } finally {
      setIsSyncingOutbox(false);
    }
  };

  const handleDismissFailedOutbox = async () => {
    if (isSyncingOutbox) return;
    setIsSyncingOutbox(true);
    try {
      const res = await backendDismissFailedOutboxItems();
      if (res?.ok) {
        showToast(`Dismissed ${res.dismissed ?? 0} failed item(s)`);
      }
      await loadCacheAndOutbox();
    } catch {
      showToast("Failed to dismiss failed items");
    } finally {
      setIsSyncingOutbox(false);
    }
  };

  const handleTravelToggle = async (val: boolean) => {
    if (onToggleTravelMode) {
      await onToggleTravelMode(val, true);
      return;
    }
    const res = await backendSetTravelMode(val, true);
    showToast(res?.ok ? (val ? "Offline Travel Mode enabled" : "Offline Travel Mode disabled") : (res?.error || "Failed to update Travel Mode"));
    refreshStatus();
  };

  const handleAutoTravelToggle = async (val: boolean) => {
    if (onToggleTravelMode) {
      await onToggleTravelMode(travelModeEnabled, false, val);
    } else {
      await backendSetTravelMode(travelModeEnabled, false, val);
    }
    await onUpdateSetting("travel_mode_auto_enabled", val);
    showToast(val ? "Auto Travel Mode enabled" : "Auto Travel Mode disabled");
  };

  const handleApplyPath = async () => {
    const trimmed = pathInput.trim();
    if (!trimmed) {
      showToast("Please enter a valid storage path");
      return;
    }
    setIsApplyingPath(true);
    try {
      const res = await backendSetOfflineStoragePath(trimmed);
      if (res?.ok || res?.success) {
        showToast(`Offline storage path updated: ${res.path || trimmed}`);
        await loadDownloads();
        onReloadOfflineDownloads?.();
        refreshStatus();
      } else {
        showToast(res?.error || "Failed to update offline storage path");
      }
    } catch {
      showToast("Failed to update offline storage path");
    } finally {
      setIsApplyingPath(false);
    }
  };

  const handleRemoveSingle = async (item: OfflineDownloadItem) => {
    try {
      const res = await backendToggleOfflineDownload(item.uri, false);
      if (res?.ok || res?.success) {
        showToast(`Removed offline download: ${item.name}`);
        await loadDownloads();
        onReloadOfflineDownloads?.();
      } else {
        showToast(res?.error || `Failed to remove ${item.name}`);
      }
    } catch {
      showToast(`Failed to remove ${item.name}`);
    }
  };

  const handleConfirmBulkDelete = async () => {
    setIsBulkDeleting(true);
    try {
      const res = await backendRemoveAllOfflineDownloads();
      if (res?.ok || res?.success) {
        showToast("All offline downloads removed");
        setShowBulkDeleteModal(false);
        await loadDownloads();
        onReloadOfflineDownloads?.();
      } else {
        showToast(res?.error || "Failed to remove all offline downloads");
      }
    } catch {
      showToast("Failed to remove all offline downloads");
    } finally {
      setIsBulkDeleting(false);
    }
  };

  const totalBytes = state.items.reduce((acc, it) => acc + (it.size_bytes || 0), 0);
  const totalUsageStr = formatBytesMb(totalBytes);
  const freeReadout = state.freeGb !== null ? `${state.freeGb.toFixed(1)} GB free` : "Checking disk...";

  return (
    <>
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px 0" }}>
          <FaWifi /> Offline & Travel Mode
        </h3>
        <ToggleField
          label={translate("settings.travelMode")}
          description="Filter library views to locally downloaded playlists, albums, and episodes"
          checked={travelModeEnabled}
          onChange={(val: boolean) => void handleTravelToggle(val)}
        />
        <ToggleField
          label="Auto-Activate on Wi-Fi Disconnect"
          description="Automatically enter Travel Mode when Wi-Fi drops (respects a 10-second wake-from-suspend grace window)"
          checked={travelModeAutoEnabled}
          onChange={(val: boolean) => void handleAutoTravelToggle(val)}
        />
        <ToggleField
          label="Show Travel Mode Button When Online"
          description="Display the quick Travel Mode pill in the modal header even when Wi-Fi is connected"
          checked={Boolean(travelModeShowWhenOnline)}
          onChange={(val: boolean) => void onUpdateSetting("travel_mode_show_when_online", val)}
        />
      </div>

      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: "0 0 8px 0" }}>
          <FaHdd /> Storage & Offline Downloads Manager
        </h3>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10, fontSize: 12 }}>
          <span style={{ fontWeight: 700 }}>
            {`${freeReadout} · ${offlineMinFreeGb.toFixed(1)} GB minimum${totalUsageStr ? ` · ${totalUsageStr} used` : ""}`}
          </span>
          <span style={{ opacity: 0.7, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {offlineStoragePath}
          </span>
        </div>

        <SliderField
          label="Minimum Free Space Guardrail (GB)"
          min={getSettingMeta("features.offline_min_free_gb")?.min ?? 0.5}
          max={getSettingMeta("features.offline_min_free_gb")?.max ?? 50}
          step={getSettingMeta("features.offline_min_free_gb")?.step ?? 0.5}
          showValue
          valueSuffix=" GB"
          value={offlineMinFreeGb}
          onChange={(val: number) =>
            void onUpdateSetting("offline_min_free_gb", clampFromMeta("features.offline_min_free_gb", val, false))
          }
        />

        <div style={{ marginTop: 10, paddingTop: 10, borderTop: "1px solid rgba(255,255,255,0.08)" }}>
          <SliderField
            label={t("settings.cacheQuotaLabel")}
            description={getSettingMeta("features.cache_quota_mb")?.description}
            min={getSettingMeta("features.cache_quota_mb")?.min ?? 250}
            max={getSettingMeta("features.cache_quota_mb")?.max ?? 1024}
            step={getSettingMeta("features.cache_quota_mb")?.step ?? 64}
            showValue
            valueSuffix=" MB"
            value={cacheQuotaMb}
            onChange={(val: number) => {
              const clamped = clampFromMeta("features.cache_quota_mb", val);
              setCacheUsage((prev) => ({ ...prev, quotaMb: clamped }));
              void onUpdateSetting("cache_quota_mb", clamped);
            }}
          />
          <Focusable
            flow-children="horizontal"
            style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginBottom: 10 }}
          >
            <span data-testid="cache-usage-readout" style={{ fontSize: 12, opacity: 0.78 }}>
              {t("settings.cacheUsageReadout", {
                usedMb: cacheUsage.usedMb.toFixed(1),
                quotaMb: String(cacheQuotaMb),
              })}
            </span>
            <DialogButton
              data-testid="clear-cache-btn"
              disabled={isClearingCache}
              onClick={() => void handleClearAllCache()}
              style={{ ...COMPACT_BTN_STYLE, minHeight: 44, padding: "8px 14px", fontSize: 12 }}
            >
              {isClearingCache ? t("common.loading") : t("settings.clearCacheBtn")}
            </DialogButton>
          </Focusable>
        </div>

        <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "flex-end", gap: 8, marginTop: 8, marginBottom: 12 }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <TextField
              label="Offline Storage Path"
              value={pathInput}
              onChange={(e: any) => setPathInput(typeof e === "string" ? e : (e?.target?.value ?? ""))}
            />
          </div>
          <DialogButton
            data-testid="apply-storage-path-btn"
            disabled={isApplyingPath}
            onClick={() => void handleApplyPath()}
            style={COMPACT_BTN_STYLE}
          >
            {isApplyingPath ? "Applying..." : "Apply Storage Path"}
          </DialogButton>
        </Focusable>

        {state.items.length === 0 ? (
          <div style={{ padding: "12px 14px", borderRadius: 8, background: "rgba(255,255,255,0.03)", marginBottom: 12 }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>No offline downloads yet</div>
            <div style={{ fontSize: 12, opacity: 0.72, lineHeight: 1.4 }}>
              Switch to Official Spotify Client and select &quot;Download for Offline&quot; on any playlist, album, or podcast episode to listen without Wi-Fi.
            </div>
          </div>
        ) : (
          <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
            {state.items.map((item) => (
              <InteractiveRow key={item.uri} onClick={() => {}} style={{ justifyContent: "space-between", gap: 8 }}>
                <div style={{ minWidth: 0, flex: 1 }}>
                  <div style={{ fontSize: 13, fontWeight: 700, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    {item.name}
                  </div>
                  <div style={{ fontSize: 11, opacity: 0.65 }}>
                    {`${item.type}${item.offline_state === "downloading" ? ` · ${item.offline_progress}%` : ""}${item.size_bytes ? ` · ${formatBytesMb(item.size_bytes)}` : ""}`}
                  </div>
                </div>
                <DialogButton
                  data-testid={`remove-offline-item-${item.uri}`}
                  onClick={() => void handleRemoveSingle(item)}
                  style={{ ...COMPACT_BTN_STYLE, fontSize: 12, padding: "6px 12px" }}
                >
                  Remove Download
                </DialogButton>
              </InteractiveRow>
            ))}
          </Focusable>
        )}

        <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "flex-end" }}>
          <DialogButton
            data-testid="remove-all-offline-btn"
            disabled={state.items.length === 0}
            onClick={() => setShowBulkDeleteModal(true)}
            style={{ ...COMPACT_BTN_STYLE, color: "#FF5555" }}
          >
            Remove All Offline Downloads
          </DialogButton>
        </Focusable>
      </div>

      {/* Offline Sync Queue (DATA-01, D-03, D-04) */}
      <div
        data-testid="offline-sync-queue-card"
        style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}
      >
        <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 8px 0" }}>
          {t("settings.offlineQueueTitle")}
        </h3>

        {outboxState.pendingCount === 0 && outboxState.failedCount === 0 ? (
          <div data-testid="offline-sync-queue-empty" style={{ padding: "8px 0" }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>
              {t("settings.offlineQueueEmptyHeading")}
            </div>
            <div style={{ fontSize: 12, opacity: 0.72, lineHeight: 1.45 }}>
              {t("settings.offlineQueueEmptyBody")}
            </div>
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
                style={{
                  padding: "8px 10px",
                  borderRadius: 8,
                  background: "rgba(229, 72, 77, 0.14)",
                  border: "1px solid rgba(229, 72, 77, 0.45)",
                  color: "#FF8A8A",
                  fontSize: 12,
                  lineHeight: 1.45,
                }}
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
                <DialogButton
                  data-testid="dismiss-failed-outbox-btn"
                  disabled={isSyncingOutbox}
                  onClick={() => void handleDismissFailedOutbox()}
                  style={{ ...COMPACT_BTN_STYLE, minHeight: 44, padding: "8px 14px", fontSize: 12 }}
                >
                  {t("settings.offlineQueueDismissFailed")}
                </DialogButton>
              )}
              <DialogButton
                data-testid="clear-outbox-btn"
                disabled={isSyncingOutbox}
                onClick={() => void handleClearOutbox()}
                style={{ ...COMPACT_BTN_STYLE, minHeight: 44, padding: "8px 14px", fontSize: 12, color: "#FF5555" }}
              >
                {t("settings.offlineQueueClear")}
              </DialogButton>
              <DialogButton
                data-testid="sync-now-outbox-btn"
                disabled={isSyncingOutbox || outboxState.pendingCount === 0}
                onClick={() => void handleSyncNowOutbox()}
                style={{
                  ...COMPACT_BTN_STYLE,
                  minHeight: 44,
                  padding: "8px 14px",
                  fontSize: 12,
                  border: "1px solid var(--deckify-accent, #1DB954)",
                }}
              >
                {isSyncingOutbox ? t("settings.offlineQueueSyncing") : t("settings.offlineQueueSyncNow")}
              </DialogButton>
            </Focusable>
          </div>
        )}
      </div>

      {showBulkDeleteModal && (
        <BulkDeleteConfirmModal
          count={state.items.length}
          isBusy={isBulkDeleting}
          onCancel={() => setShowBulkDeleteModal(false)}
          onConfirm={() => void handleConfirmBulkDelete()}
        />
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
              const res = await backendSetSetting("crossfade_seconds", clamped);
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

const backendResetListeningStats = callable<[], { ok: boolean; error?: string }>(
  "reset_listening_stats"
);

export const SettingsTab: FC<SettingsTabProps> = ({
  status,
  ecoStatus,
  refreshStatus,
  showToast,
  travelModeEnabled,
  travelModeAutoEnabled,
  onToggleTravelMode,
  offlineMinFreeGb,
  offlineStoragePath,
  onReloadOfflineDownloads,
  featureStatuses,
  onFeatureToggled,
}) => {
  const {
    featureStatuses: effectiveFeatureStatuses,
    setFeatureStatuses: setEffectiveFeatureStatuses,
  } = useFeatureStatuses(featureStatuses);

  const handleToggleFeature = useCallback(
    async (featureId: string, enabled: boolean) => {
      try {
        const res = await backendSetFeatureEnabled(featureId, enabled);
        if (res && res.ok === false) {
          showToast(res.error || `Failed to toggle ${featureId}`);
          return;
        }
        let nextStatuses: FeatureStatus[] = [];
        try {
          nextStatuses = normalizeFeatureStatuses(await backendGetFeatureStatuses());
        } catch {
          nextStatuses = [];
        }
        if (nextStatuses.length === 0) {
          nextStatuses = effectiveFeatureStatuses.map((item) =>
            item.feature_id === featureId
              ? {
                  ...item,
                  ...(res?.status ?? {}),
                  enabled,
                  quarantined: enabled ? false : item.quarantined,
                }
              : item
          );
        }
        setEffectiveFeatureStatuses(nextStatuses);
        onFeatureToggled?.(nextStatuses);
      } catch {
        showToast(`Failed to toggle ${featureId}`);
      }
    },
    [effectiveFeatureStatuses, onFeatureToggled, setEffectiveFeatureStatuses, showToast]
  );
  const [audioSinks, setAudioSinks] = useState<AudioSinkInfo[]>([]);
  const [officialClientStatus, setOfficialClientStatus] = useState<{ running: boolean; logged_in: boolean } | null>(null);
  const [localSettings, setLocalSettings] = useState<Record<string, any>>(() => status?.settings || {});
  const [deprecationWarnings, setDeprecationWarnings] = useState<
    Array<{ category: string; key: string; replacement?: string; message?: string }>
  >([]);
  const [liveResilienceStatus, setLiveResilienceStatus] = useState<ResilienceStatusInfo | null>(
    () => status?.resilience_status ?? null
  );
  const [liveMprisStatus, setLiveMprisStatus] = useState<MprisStatusInfo | null>(
    () => status?.mpris_status ?? null
  );
  const [liveEcoStatus, setLiveEcoStatus] = useState<EcoStatusInfo | null>(
    () => ecoStatus ?? status?.eco_status ?? null
  );
  const [liveGameOverride, setLiveGameOverride] = useState<ActiveGameOverrideInfo | null>(
    () => status?.active_game_override ?? null
  );
  const [localEqPreset, setLocalEqPreset] = useState<EqualizerPreset>(
    () => (status?.settings?.eq_preset as EqualizerPreset) || "flat"
  );
  const [localCustomBands, setLocalCustomBands] = useState<number[]>(() =>
    normalizeEqBands(status?.settings?.eq_custom_bands)
  );
  const [localBands, setLocalBands] = useState<number[]>(() => {
    const preset = (status?.settings?.eq_preset as EqualizerPreset) || "flat";
    if (preset === "custom") {
      return normalizeEqBands(status?.settings?.eq_custom_bands);
    }
    return [...(EQ_PRESET_CURVES[preset] || EQ_PRESET_CURVES.flat)];
  });
  const [steamMenuPos, setSteamMenuPos] = useState<number>(() => {
    try {
      const saved = localStorage.getItem("DECKIFY_MENU_POSITION");
      return saved ? parseInt(saved, 10) : 5;
    } catch {
      return 5;
    }
  });
  const [showResetStatsModal, setShowResetStatsModal] = useState<boolean>(false);
  const [resettingStats, setResettingStats] = useState<boolean>(false);

  const loadAudioSinks = useCallback(async () => {
    try {
      const res = await backendGetAudioSinks();
      if (res.ok && res.sinks) setAudioSinks(res.sinks);
    } catch {}
  }, []);

  const checkOfficialClient = useCallback(async () => {
    try {
      const res = await backendGetSpotifyClientAuthStatus();
      if (res.ok) {
        setOfficialClientStatus({ running: res.running, logged_in: res.logged_in });
      }
    } catch {}
  }, []);

  useEffect(() => {
    loadAudioSinks();
    checkOfficialClient();
  }, [loadAudioSinks, checkOfficialClient]);

  const eqDirtyUntilRef = useRef<number>(0);
  const lastSyncedEqRef = useRef<string>("");
  const localBandsRef = useRef<number[]>(localBands);
  localBandsRef.current = localBands;

  const handleBandChange = useCallback(async (idx: number, rawVal: number) => {
    const clamped = Math.min(12, Math.max(-12, Math.round(rawVal * 2) / 2));
    const nextBands = localBandsRef.current.map((b, i) => (i === idx ? clamped : b));
    localBandsRef.current = nextBands;
    eqDirtyUntilRef.current = Date.now() + 2500;
    lastSyncedEqRef.current = `custom:${nextBands.join(",")}`;
    setLocalBands(nextBands);
    setLocalCustomBands(nextBands);
    setLocalEqPreset("custom");
    const res = await backendSetEqBands(nextBands);
    if (res && res.ok === false) {
      showToast("Equalizer engine unavailable — routed directly to hardware output");
    }
  }, [showToast]);

  useEffect(() => {
    if (status?.settings) {
      setLocalSettings((prev) => ({ ...prev, ...status.settings }));
      const nextPreset = (status.settings.eq_preset as EqualizerPreset) || "flat";
      const nextCustom = normalizeEqBands(status.settings.eq_custom_bands);
      const sig = `${nextPreset}:${nextCustom.join(",")}`;
      if (Date.now() >= eqDirtyUntilRef.current && sig !== lastSyncedEqRef.current) {
        lastSyncedEqRef.current = sig;
        setLocalEqPreset(nextPreset);
        setLocalCustomBands(nextCustom);
        const resolved =
          nextPreset === "custom"
            ? nextCustom
            : [...(EQ_PRESET_CURVES[nextPreset] || EQ_PRESET_CURVES.flat)];
        localBandsRef.current = resolved;
        setLocalBands(resolved);
      }
    }
  }, [status?.settings]);

  useEffect(() => {
    const handler = (st: any) => {
      if (st && typeof st === "object") {
        setLocalSettings((prev) => ({ ...prev, ...st }));
      }
    };
    const listener = addEventListener<[any]>("settings_changed", handler);
    return () => {
      removeEventListener("settings_changed", listener);
    };
  }, []);

  useEffect(() => {
    const handler = () => {
      refreshStatus();
      loadAudioSinks();
    };
    const listener = addEventListener<[any]>("dock_audio_switched", handler);
    return () => {
      removeEventListener("dock_audio_switched", listener);
    };
  }, [refreshStatus, loadAudioSinks]);

  useEffect(() => {
    if (status?.resilience_status !== undefined) {
      setLiveResilienceStatus(status.resilience_status ?? null);
    }
  }, [status?.resilience_status]);

  useEffect(() => {
    const handler = (data: any) => {
      if (data && typeof data === "object") {
        setLiveResilienceStatus(data as ResilienceStatusInfo);
      }
      refreshStatus();
    };
    const listener = addEventListener<[any]>("resilience_status", handler);
    return () => {
      removeEventListener("resilience_status", listener);
    };
  }, [refreshStatus]);

  useEffect(() => {
    if (status?.mpris_status !== undefined) {
      setLiveMprisStatus(status.mpris_status ?? null);
    }
  }, [status?.mpris_status]);

  useEffect(() => {
    const handler = (data: any) => {
      if (data && typeof data === "object") {
        setLiveMprisStatus(data as MprisStatusInfo);
      }
      refreshStatus();
    };
    const listener = addEventListener<[any]>("mpris_status", handler);
    return () => {
      removeEventListener("mpris_status", listener);
    };
  }, [refreshStatus]);

  useEffect(() => {
    if (status?.active_game_override !== undefined) {
      setLiveGameOverride(status.active_game_override ?? null);
    }
  }, [status?.active_game_override]);

  useEffect(() => {
    const handler = (data: any) => {
      if (data && data.active && data.eq_preset) {
        setLiveGameOverride({
          app_id: typeof data.app_id === "number" ? data.app_id : null,
          app_name: String(data.app_name || ""),
          eq_preset: data.eq_preset as EqualizerPreset,
        });
      } else {
        setLiveGameOverride(null);
      }
      refreshStatus();
    };
    const listener = addEventListener<[any]>("game_audio_override_changed", handler);
    return () => {
      removeEventListener("game_audio_override_changed", listener);
    };
  }, [refreshStatus]);

  useEffect(() => {
    const next = ecoStatus ?? status?.eco_status;
    if (next !== undefined) {
      setLiveEcoStatus(next ?? null);
    }
  }, [ecoStatus, status?.eco_status]);

  useEffect(() => {
    const handler = (data: unknown) => {
      if (data && typeof data === "object") {
        setLiveEcoStatus(data as EcoStatusInfo);
      }
      refreshStatus();
    };
    const listener = addEventListener<[unknown]>("eco_status_changed", handler);
    return () => {
      removeEventListener("eco_status_changed", listener);
    };
  }, [refreshStatus]);

  const updateSetting = useCallback(
    async (key: string, value: unknown) => {
      const previous =
        localSettings[key] ??
        (status?.settings as Record<string, unknown> | undefined)?.[key];
      setLocalSettings((prev) => ({ ...prev, [key]: value }));
      try {
        const res = await backendSetSetting(key, value);
        if (res && res.ok === false) {
          setLocalSettings((prev) => ({ ...prev, [key]: previous }));
          showToast("Failed to save setting — please try again.");
          return;
        }
        refreshStatus();
      } catch {
        setLocalSettings((prev) => ({ ...prev, [key]: previous }));
        showToast("Failed to save setting — please try again.");
      }
    },
    [localSettings, refreshStatus, showToast, status?.settings]
  );

  const effectiveEcoStatus = ecoStatus ?? liveEcoStatus ?? status?.eco_status ?? null;
  const activeTrack = status?.track || status?.track_meta || null;
  const activeArtworkUrl = activeTrack?.artwork_url || activeTrack?.image_url || null;

  const handlePhase21Setting = useCallback(
    async (key: string, value: unknown) => {
      setLocalSettings((prev) => ({ ...prev, [key]: value }));
      try {
        const res = await backendSetSetting(key, value);
        if (res && res.ok === false) {
          showToast("Failed to save setting — please try again.");
          return;
        }
        refreshStatus();
      } catch {
        showToast("Failed to save setting — please try again.");
      }
    },
    [refreshStatus, showToast]
  );

  const handleSelectAccentTheme = useCallback(
    (mode: AccentThemeMode) => {
      void syncThemeFromState({
        accentTheme: mode,
        artworkUrl: activeArtworkUrl,
        animationsSuspended: Boolean(effectiveEcoStatus?.animations_suspended),
      });
      void handlePhase21Setting("accent_theme", mode);
    },
    [activeArtworkUrl, effectiveEcoStatus?.animations_suspended, handlePhase21Setting]
  );

  const currentChordBindings = (localSettings.gamepad_chord_bindings ??
    status?.settings?.gamepad_chord_bindings ??
    DEFAULT_CHORD_BINDINGS) as ChordBindingsMap;
  const currentChordBindingsRef = useRef<ChordBindingsMap>(currentChordBindings);
  currentChordBindingsRef.current = currentChordBindings;

  const handleSaveChordBindings = useCallback(
    async (next: ChordBindingsMap): Promise<boolean> => {
      const prevBindings = currentChordBindingsRef.current;
      const fullNext = buildFullChordBindings(next, prevBindings);
      setLocalSettings((prev) => ({ ...prev, gamepad_chord_bindings: fullNext }));
      try {
        const res = await backendSetSetting("gamepad_chord_bindings", fullNext);
        if (!res?.ok) {
          setLocalSettings((prev) => ({ ...prev, gamepad_chord_bindings: prevBindings }));
          showToast("Failed to save chord bindings — try again.");
          return false;
        }
        refreshStatus();
        return true;
      } catch {
        setLocalSettings((prev) => ({ ...prev, gamepad_chord_bindings: prevBindings }));
        showToast("Failed to save chord bindings — try again.");
        return false;
      }
    },
    [refreshStatus, showToast]
  );

  const audioBackend = (
    status?.settings?.audio_backend ||
    getSettingMeta("audio.audio_backend")?.default ||
    "librespot"
  ) as AudioBackend;
  const audioQuality =
    status?.settings?.audio_quality ||
    (getSettingMeta("audio.audio_quality")?.default as string) ||
    "320";
  const isDevMode =
    Boolean((import.meta as unknown as { env?: Record<string, unknown> })?.env?.DEV) ||
    localSettings.dev_mode === true ||
    (status?.settings as Record<string, unknown> | undefined)?.dev_mode === true;

  useEffect(() => {
    if (!isDevMode) {
      setDeprecationWarnings([]);
      return;
    }
    let cancelled = false;
    backendGetDeprecationWarnings()
      .then((res) => {
        if (!cancelled && res?.ok && Array.isArray(res.warnings)) {
          setDeprecationWarnings(res.warnings);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [isDevMode]);

  const { t } = useTranslation();
  const currentUiLang = (localSettings.ui_language ??
    (status?.settings as { ui_language?: UiLanguageSetting } | undefined)?.ui_language ??
    "auto") as UiLanguageSetting;
  const uiLanguageOptions = [
    { data: "auto", label: t("settings.uiLanguageAuto") },
    ...SUPPORTED_LOCALES.map((loc) => ({ data: loc, label: LOCALE_LABELS[loc] ?? loc })),
  ];

  return (
    <div style={{ maxWidth: 640 }}>
      <h2 style={{ fontSize: 20, fontWeight: 700, marginBottom: 16 }}>{t("settings.pageTitle")}</h2>

      {isDevMode && deprecationWarnings.length > 0 && (
        <div
          data-testid="dev-deprecation-banner"
          style={{
            marginBottom: 16,
            padding: "12px 16px",
            borderRadius: 8,
            background: "rgba(255, 193, 7, 0.14)",
            border: "1px solid rgba(255, 193, 7, 0.35)",
            color: "#FFD54F",
          }}
        >
          <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.2, marginBottom: 4 }}>
            {`Dev Notice: ${deprecationWarnings.length} deprecated v1 setting key(s) or legacy API alias(es) used this session. Check Decky logs for migration details.`}
          </div>
          {deprecationWarnings.slice(0, 4).map((w, idx) => (
            <div key={`${w.category}:${w.key}:${idx}`} style={{ fontSize: 14, fontWeight: 400, lineHeight: 1.5, opacity: 0.9 }}>
              {`${w.key}${w.replacement ? ` \u2192 ${w.replacement}` : ""}`}
            </div>
          ))}
        </div>
      )}

      {/* Backend & Quality */}
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>{t("settings.playbackEngine")}</h3>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 10, marginBottom: 14 }}>
          <InteractiveRow
            onClick={async () => {
              await backendSetSetting("audio_backend", "librespot");
              showToast("Switched to Librespot");
              refreshStatus();
            }}
            active={audioBackend === "librespot"}
            style={{ flex: 1, justifyContent: "center", padding: "10px", fontWeight: 700 }}
          >
            Librespot (Built-in)
          </InteractiveRow>

          <InteractiveRow
            onClick={async () => {
              await backendSetSetting("audio_backend", "spotify_client");
              showToast("Switched to Official Spotify Client");
              refreshStatus();
              checkOfficialClient();
            }}
            active={audioBackend === "spotify_client"}
            style={{ flex: 1, justifyContent: "center", padding: "10px", fontWeight: 700 }}
          >
            Official Spotify Client
          </InteractiveRow>
        </Focusable>

        {/* Official Spotify Client Connection Status */}
        {audioBackend === "spotify_client" && (
          <div
            style={{
              marginBottom: 14,
              padding: 10,
              borderRadius: 8,
              background: "rgba(255,255,255,0.06)",
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
            }}
          >
            <div>
              <div style={{ fontSize: 12, fontWeight: 700 }}>Official Client Link</div>
              <div style={{ fontSize: 11, opacity: 0.6 }}>
                {officialClientStatus?.logged_in
                  ? "Connected & Logged In via Spotify Connect"
                  : officialClientStatus?.running
                  ? "Running (Awaiting Login/Zeroconf link)"
                  : "Not detected / starting"}
              </div>
            </div>
            <InteractiveRow
              onClick={checkOfficialClient}
              style={{ padding: "5px 12px", fontSize: 11, background: "var(--deckify-accent, #1DB954)", color: "#000", fontWeight: 700 }}
            >
              Check Status
            </InteractiveRow>
          </div>
        )}

        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>{t("settings.audioQuality")}</h3>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
          {(getSettingMeta("audio.audio_quality")?.options ?? ["96", "160", "320", "lossless"]).map((q) => {
            const active = audioQuality === q;
            const disabled = q === "lossless" && audioBackend !== "spotify_client";
            return (
              <InteractiveRow
                key={q}
                onClick={async () => {
                  if (disabled) return;
                  await backendSetSetting("audio_quality", q);
                  showToast(`Quality set to ${q === "lossless" ? "FLAC Lossless" : q + " kbps"}`);
                  refreshStatus();
                }}
                active={active}
                style={{
                  flex: 1,
                  justifyContent: "center",
                  padding: "8px",
                  fontWeight: 700,
                  fontSize: 12,
                  opacity: disabled ? 0.35 : 1,
                }}
              >
                {q === "lossless" ? "FLAC Lossless" : `${q}k`}
              </InteractiveRow>
            );
          })}
        </Focusable>
      </div>

      {/* Advanced Playback Settings (Bit-Perfect, Gapless, Normalisation, Autoplay) */}
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 10 }}>
          Playback & Audiophile Features
        </h3>

        {/* Bit-Perfect Clock */}
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.bit_perfect_clock ?? true;
            await backendSetSetting("bit_perfect_clock", !cur);
            showToast(!cur ? "Bit-Perfect Clock enabled" : "Bit-Perfect Clock disabled");
            refreshStatus();
          }}
          active={status?.settings?.bit_perfect_clock ?? true}
          style={{ justifyContent: "space-between", marginBottom: 10 }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Bit-Perfect Output Clock</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Direct sample rate sync (44.1/48kHz), prevents ALSA jitter</div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: (status?.settings?.bit_perfect_clock ?? true) ? "var(--deckify-accent, #1DB954)" : "#888",
            }}
          >
            {(status?.settings?.bit_perfect_clock ?? true) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {/* Gapless Playback */}
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.gapless ?? true;
            await backendSetSetting("gapless", !cur);
            showToast(!cur ? "Gapless playback enabled" : "Gapless playback disabled");
            refreshStatus();
          }}
          active={status?.settings?.gapless ?? true}
          style={{ justifyContent: "space-between", marginBottom: 10 }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Gapless Playback</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Seamless transition between consecutive album tracks</div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: (status?.settings?.gapless ?? true) ? "var(--deckify-accent, #1DB954)" : "#888",
            }}
          >
            {(status?.settings?.gapless ?? true) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {/* Autoplay */}
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.autoplay ?? true;
            await backendSetSetting("autoplay", !cur);
            showToast(!cur ? "Autoplay enabled" : "Autoplay disabled");
            refreshStatus();
          }}
          active={status?.settings?.autoplay ?? true}
          style={{ justifyContent: "space-between", marginBottom: 10 }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Autoplay Similar Music</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Keep music streaming automatically when queue finishes</div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: (status?.settings?.autoplay ?? true) ? "var(--deckify-accent, #1DB954)" : "#888",
            }}
          >
            {(status?.settings?.autoplay ?? true) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {/* Volume Normalisation */}
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.normalisation ?? true;
            await backendSetSetting("normalisation", !cur);
            showToast(!cur ? "Volume Normalisation enabled" : "Volume Normalisation disabled");
            refreshStatus();
          }}
          active={status?.settings?.normalisation ?? true}
          style={{
            justifyContent: "space-between",
            marginBottom: (status?.settings?.normalisation ?? true) ? 8 : 0,
          }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Volume Normalisation</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Equalize track volumes (ReplayGain)</div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: (status?.settings?.normalisation ?? true) ? "var(--deckify-accent, #1DB954)" : "#888",
            }}
          >
            {(status?.settings?.normalisation ?? true) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {(status?.settings?.normalisation ?? true) && (
          <div style={{ paddingLeft: 12, borderLeft: "2px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.4)", marginTop: 6 }}>
            <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 6 }}>Normalisation Pre-Gain:</div>
            <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6 }}>
              {[-5.0, 0.0, 3.0, 6.0].map((gain) => (
                <InteractiveRow
                  key={gain}
                  onClick={async () => {
                    await backendSetSetting("normalisation_pregain", gain);
                    showToast(`Pre-gain: ${gain > 0 ? "+" : ""}${gain} dB`);
                    refreshStatus();
                  }}
                  active={(status?.settings?.normalisation_pregain ?? 0.0) === gain}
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
                rgOptions={(
                  getSettingMeta("audio.normalisation_gain_type")?.options ?? ["track", "album", "auto"]
                ).map((opt) => ({
                  data: opt,
                  label: opt.charAt(0).toUpperCase() + opt.slice(1),
                }))}
                selectedOption={
                  localSettings.normalisation_gain_type ??
                  status?.settings?.normalisation_gain_type ??
                  (getSettingMeta("audio.normalisation_gain_type")?.default as string) ??
                  "track"
                }
                onChange={(opt: { data: string }) => {
                  void updateSetting("normalisation_gain_type", opt.data);
                }}
              />
            </div>
          </div>
        )}

        <CrossfadeSettingRow
          initialValue={status?.settings?.crossfade_seconds ?? 0}
          audioBackend={status?.audio_backend ?? audioBackend}
          showToast={showToast}
          refreshStatus={refreshStatus}
        />
      </div>

      {/* Equalizer & Audio Presets */}
      {isFeatureActive(effectiveFeatureStatuses, "equalizer") && (
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            gap: 8,
            marginBottom: liveGameOverride?.eq_preset ? 6 : 10,
          }}
        >
          <h3
            style={{
              fontSize: 14,
              fontWeight: 700,
              color: "var(--deckify-accent, #1DB954)",
              margin: 0,
              display: "flex",
              alignItems: "center",
              gap: 8,
              flexShrink: 0,
            }}
          >
            <FaSlidersH /> Equalizer & Audio Presets
          </h3>
          {localEqPreset === "flat" ? (
            <span style={{ fontSize: 12, fontWeight: 700, opacity: 0.6, flexShrink: 0 }}>Bypass (0.0 dB)</span>
          ) : (
            <span style={{ fontSize: 12, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", flexShrink: 0 }}>
              {`Preamp: ${(Math.max(0, ...localBands) > 0 ? -Math.max(0, ...localBands) : 0).toFixed(1)} dB`}
            </span>
          )}
        </div>
        {liveGameOverride?.eq_preset && (
          <div
            data-testid="active-game-eq-override-badge"
            style={{
              display: "flex",
              alignItems: "center",
              width: "100%",
              boxSizing: "border-box",
              minWidth: 0,
              marginBottom: 6,
              padding: "4px 10px",
              borderRadius: 6,
              background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
              color: "var(--deckify-accent, #1DB954)",
              fontSize: 12,
              fontWeight: 700,
              lineHeight: 1.3,
            }}
          >
            <span style={{ flexShrink: 0, whiteSpace: "pre" }}>Active Game EQ Override: </span>
            <span
              style={{
                flex: "0 1 auto",
                minWidth: 0,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {liveGameOverride.app_name || `App ${liveGameOverride.app_id}`}
            </span>
            <span style={{ flexShrink: 0, whiteSpace: "pre" }}>
              {` (${EQ_PRESET_LABELS[liveGameOverride.eq_preset] ?? liveGameOverride.eq_preset})`}
            </span>
          </div>
        )}
        {liveGameOverride?.eq_preset && (
          <div style={{ fontSize: 14, fontWeight: 400, lineHeight: 1.5, opacity: 0.75, marginBottom: 10 }}>
            {`Edits below update your global baseline and apply automatically after ${liveGameOverride.app_name || "the active game"} exits.`}
          </div>
        )}
        {EQ_PRESET_ROWS.map((row, rowIdx) => (
          <Focusable
            key={rowIdx}
            flow-children="horizontal"
            style={{ display: "flex", gap: 8, marginBottom: rowIdx === 0 ? 8 : 16 }}
          >
            {row.map((eq) => (
              <InteractiveRow
                key={eq.id}
                onClick={async () => {
                  eqDirtyUntilRef.current = Date.now() + 2500;
                  setLocalEqPreset(eq.id);
                  const resolved =
                    eq.id === "custom"
                      ? [...localCustomBands]
                      : [...EQ_PRESET_CURVES[eq.id]];
                  localBandsRef.current = resolved;
                  setLocalBands(resolved);
                  lastSyncedEqRef.current = `${eq.id}:${localCustomBands.join(",")}`;
                  const res = await backendSetSetting("eq_preset", eq.id);
                  if (res && res.ok === false) {
                    showToast("Equalizer engine unavailable — routed directly to hardware output");
                  } else {
                    showToast(`Audio preset: ${eq.label}`);
                    refreshStatus();
                  }
                }}
                active={localEqPreset === eq.id}
                style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}
              >
                {eq.label}
              </InteractiveRow>
            ))}
          </Focusable>
        ))}
        {renderEqBandFaders({ bands: localBands, onBandChange: handleBandChange })}
      </div>
      )}

      {/* PipeWire Audio Output Sink Selector */}
      {audioSinks.length > 0 && (
        <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
          <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 8 }}>
            Audio Output Sink (PipeWire)
          </h3>
          <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
            {audioSinks.map((s) => {
              const isActive = s.is_active ?? s.is_default;
              return (
                <InteractiveRow
                  key={s.name}
                  onClick={async () => {
                    const res = await backendSetAudioSink(s.name);
                    if (res?.ok !== false) {
                      showToast(`Output set to ${s.description || s.name}`);
                    } else {
                      showToast(res?.error || "Failed to switch audio output");
                    }
                    await loadAudioSinks();
                    await refreshStatus();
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
      )}

      {/* Docked Audio-Switching */}
      {isFeatureActive(effectiveFeatureStatuses, "dock") && (() => {
        const dockAutoSwitchEnabled = Boolean(localSettings.dock_auto_switch_enabled ?? false);
        const dockRespectBluetooth = localSettings.dock_respect_bluetooth ?? true;
        const dockPauseOnUndock = Boolean(localSettings.dock_pause_on_undock ?? false);
        const dockToastEnabled = localSettings.dock_toast_enabled ?? true;
        const dockTargetSink = (localSettings.dock_target_sink as string) || "auto";
        const dockStatus = status?.dock_status;
        const hasExternalDockSink = audioSinks.some(
          (s) =>
            s.name.startsWith("alsa_output.usb-") ||
            s.name.includes(".usb-") ||
            (s.name.startsWith("alsa_output.pci-") && s.name.toLowerCase().includes("hdmi"))
        );

        let badgeLabel = "Monitoring";
        let badgeStyle: Record<string, any> = { opacity: 0.7 };
        if (!dockAutoSwitchEnabled) {
          badgeLabel = "Disabled";
          badgeStyle = { opacity: 0.6 };
        } else if (dockStatus?.status === "docked") {
          badgeLabel = `Docked: ${dockStatus.active_sink_label || dockStatus.active_sink || "External"}`;
          badgeStyle = { color: "var(--deckify-accent, #1DB954)" };
        } else if (dockStatus?.status === "bluetooth_held") {
          badgeLabel = "Bluetooth Held";
          badgeStyle = { opacity: 0.8 };
        } else if (dockStatus?.status === "manual_override") {
          badgeLabel = "Manual Override";
          badgeStyle = { opacity: 0.8 };
        }

        return (
          <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
                <FaPlug /> {t("settings.dockAudio")}
              </h3>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  ...badgeStyle,
                }}
              >
                {badgeLabel}
              </span>
            </div>

            <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4, marginBottom: 16 }}>
              <ToggleField
                label={t("settings.autoSwitchDock")}
                description="Automatically route Deckify to a USB-DAC or HDMI sink on startup and hotplug (with Bit-Perfect Clock)."
                checked={dockAutoSwitchEnabled}
                onChange={(v: boolean) => {
                  updateSetting("dock_auto_switch_enabled", v);
                  showToast(v ? "Docked audio-switching enabled" : "Docked audio-switching disabled");
                }}
              />
              <ToggleField
                label={t("settings.respectBt")}
                description="Keep audio on active Bluetooth headphones when docking; switches to dock if Bluetooth disconnects."
                checked={dockRespectBluetooth}
                onChange={(v: boolean) => updateSetting("dock_respect_bluetooth", v)}
              />
              <ToggleField
                label={t("settings.pauseUndock")}
                description="Pause Spotify playback automatically when the designated dock or DAC is disconnected."
                checked={dockPauseOnUndock}
                onChange={(v: boolean) => updateSetting("dock_pause_on_undock", v)}
              />
              <ToggleField
                label={t("settings.autoPauseAudioDisconnect")}
                description={
                  getSettingMeta("audio.auto_pause_on_sink_loss")?.description ||
                  "Pause playback automatically when Bluetooth, HDMI, or USB audio output disconnects"
                }
                checked={Boolean(
                  localSettings.auto_pause_on_sink_loss ??
                    status?.settings?.auto_pause_on_sink_loss ??
                    getSettingMeta("audio.auto_pause_on_sink_loss")?.default ??
                    true
                )}
                onChange={(v: boolean) => void updateSetting("auto_pause_on_sink_loss", v)}
              />
              <ToggleField
                label={t("settings.dockToasts")}
                description="Show a brief notification when Deckify switches audio sinks on dock or undock."
                checked={dockToastEnabled}
                onChange={(v: boolean) => updateSetting("dock_toast_enabled", v)}
              />
            </Focusable>

            <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.8, marginBottom: 8 }}>
              Target Dock / DAC Sink
            </div>
            <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <InteractiveRow
                onClick={() => {
                  updateSetting("dock_target_sink", "auto");
                  showToast("Dock target: Auto (USB-DAC / HDMI)");
                }}
                active={dockTargetSink === "auto"}
                style={{ justifyContent: "space-between", gap: 8 }}
              >
                <span
                  style={{
                    fontSize: 12,
                    fontWeight: 700,
                    minWidth: 0,
                    overflow: "hidden",
                    textOverflow: "ellipsis",
                    whiteSpace: "nowrap",
                  }}
                >
                  Auto (USB-DAC / HDMI)
                </span>
                <span style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                  <span style={{ fontSize: 12, opacity: 0.6 }}>USB-DAC &gt; HDMI</span>
                  {dockTargetSink === "auto" && (
                    <span style={{ fontSize: 12, color: "var(--deckify-accent, #1DB954)", fontWeight: 700 }}>Active</span>
                  )}
                </span>
              </InteractiveRow>
              {audioSinks.map((s) => (
                <InteractiveRow
                  key={s.name}
                  onClick={() => {
                    updateSetting("dock_target_sink", s.name);
                    showToast(`Dock target: ${s.description || s.name}`);
                  }}
                  active={dockTargetSink === s.name}
                  style={{ justifyContent: "space-between", gap: 8 }}
                >
                  <span
                    style={{
                      fontSize: 12,
                      fontWeight: 700,
                      minWidth: 0,
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {s.description || s.name}
                  </span>
                  {dockTargetSink === s.name && (
                    <span style={{ fontSize: 12, color: "var(--deckify-accent, #1DB954)", fontWeight: 700, flexShrink: 0 }}>
                      Active
                    </span>
                  )}
                </InteractiveRow>
              ))}
            </Focusable>

            {!hasExternalDockSink && (
              <div style={{ marginTop: 8, opacity: 0.7 }}>
                <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                  No External Dock / DAC Sinks Detected
                </div>
                <div style={{ fontSize: 14, lineHeight: 1.5 }}>
                  Connect a USB-DAC or HDMI dock/display to route Deckify automatically, or keep Auto (USB-DAC / HDMI) selected for hotplug detection.
                </div>
              </div>
            )}
          </div>
        );
      })()}

      {/* Playback Resilience */}
      {(() => {
        const autoResume = Boolean(
          localSettings.resilience_auto_resume ?? status?.settings?.resilience_auto_resume ?? true
        );
        const neverExpires = Boolean(
          localSettings.resilience_bookmark_never_expires ??
            status?.settings?.resilience_bookmark_never_expires ??
            false
        );
        const rawExpiryHours = Number(
          localSettings.resilience_bookmark_expiry_hours ??
            status?.settings?.resilience_bookmark_expiry_hours ??
            12
        );
        const expiryHours = Number.isFinite(rawExpiryHours)
          ? Math.min(24, Math.max(1, Math.round(rawExpiryHours)))
          : 12;
        const toastEnabled = Boolean(
          localSettings.resilience_toast_enabled ?? status?.settings?.resilience_toast_enabled ?? true
        );
        const promptHeldEnabled = Boolean(
          localSettings.resilience_prompt_held_enabled ??
            status?.settings?.resilience_prompt_held_enabled ??
            true
        );
        const resilienceStatus = liveResilienceStatus ?? status?.resilience_status ?? null;
        const isOneventLive =
          Boolean(resilienceStatus?.onevent_healthy) && resilienceStatus?.polling_mode === "onevent";
        const badgeLabel = isOneventLive ? "--onevent Live (20s poll)" : "Fallback Poll (3s)";
        const badgeStyle: Record<string, any> = isOneventLive
          ? { color: "var(--deckify-accent, #1DB954)" }
          : { opacity: 0.7 };
        const heldBookmark = resilienceStatus?.held_bookmark ?? null;
        const heldReasonLabel =
          resilienceStatus?.held_reason === "remote_active"
            ? "Yielded to another active device"
            : "Bookmark expired";

        return (
          <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
                Playback Resilience
              </h3>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  ...badgeStyle,
                }}
              >
                {badgeLabel}
              </span>
            </div>

            <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <ToggleField
                label={t("settings.autoResumeWake")}
                description="Automatically restore active playback after Steam Deck sleep or Wi-Fi recovery."
                checked={autoResume}
                onChange={(v: boolean) => {
                  void updateSetting("resilience_auto_resume", v);
                  showToast(v ? "Auto-resume enabled" : "Auto-resume disabled");
                }}
              />
              <ToggleField
                label="Never Expire Bookmark"
                description="Keep saved session bookmarks indefinitely regardless of how long the Deck slept."
                checked={neverExpires}
                onChange={(v: boolean) => {
                  void updateSetting("resilience_bookmark_never_expires", v);
                }}
              />
              {!neverExpires && (
                <SliderField
                  label="Bookmark Expiry (Hours)"
                  min={getSettingMeta("playback.resilience_bookmark_expiry_hours")?.min ?? 1}
                  max={getSettingMeta("playback.resilience_bookmark_expiry_hours")?.max ?? 24}
                  step={getSettingMeta("playback.resilience_bookmark_expiry_hours")?.step ?? 1}
                  showValue
                  value={expiryHours}
                  onChange={async (val: number) => {
                    const clamped = clampFromMeta("playback.resilience_bookmark_expiry_hours", val);
                    await updateSetting("resilience_bookmark_expiry_hours", clamped);
                  }}
                />
              )}
              <ToggleField
                label="Restore Toast Notifications"
                description="Show a brief notification when Deckify automatically resumes a saved session."
                checked={toastEnabled}
                onChange={(v: boolean) => {
                  void updateSetting("resilience_toast_enabled", v);
                }}
              />
              <ToggleField
                label="Prompt Held Bookmark in QAM"
                description="Show a compact Resume Bookmark button in the Quick Access Menu when a bookmark is held."
                checked={promptHeldEnabled}
                onChange={(v: boolean) => {
                  void updateSetting("resilience_prompt_held_enabled", v);
                }}
              />
            </Focusable>

            {heldBookmark && (
              <div
                style={{
                  marginTop: 12,
                  padding: 10,
                  borderRadius: 8,
                  background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.08)",
                  border: "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.25)",
                }}
              >
                <div style={{ fontSize: 12, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 4 }}>
                  Held Session Bookmark:{" "}
                  {heldBookmark.track_name
                    ? `${heldBookmark.track_name}${heldBookmark.artist ? ` — ${heldBookmark.artist}` : ""}`
                    : heldBookmark.track_uri}
                </div>
                <div style={{ fontSize: 12, opacity: 0.75, marginBottom: 8 }}>
                  {heldReasonLabel}
                </div>
                <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
                  <DialogButton
                    style={{ minWidth: "auto", padding: "6px 12px", fontSize: 12, color: "var(--deckify-accent, #1DB954)" }}
                    onClick={async () => {
                      const res = await backendRestoreBookmark();
                      if (res?.ok) {
                        setLiveResilienceStatus((prev) =>
                          prev ? { ...prev, held_bookmark: null, held_reason: null } : prev
                        );
                        showToast("Bookmark restored");
                        refreshStatus();
                      } else {
                        showToast(res?.error || "Failed to restore bookmark");
                      }
                    }}
                  >
                    Resume Bookmark
                  </DialogButton>
                  <DialogButton
                    style={{ minWidth: "auto", padding: "6px 12px", fontSize: 12 }}
                    onClick={async () => {
                      await backendDismissBookmark();
                      setLiveResilienceStatus((prev) =>
                        prev ? { ...prev, held_bookmark: null, held_reason: null } : prev
                      );
                      showToast("Bookmark dismissed");
                      refreshStatus();
                    }}
                  >
                    Dismiss
                  </DialogButton>
                </Focusable>
              </div>
            )}
          </div>
        );
      })()}

      {/* Bluetooth & Media Controls (MPRIS2) */}
      {(() => {
        const mprisEnabled = Boolean(
          localSettings.mpris_enabled ?? status?.settings?.mpris_enabled ?? true
        );
        const mprisAutoProxy = Boolean(
          localSettings.mpris_auto_proxy ?? status?.settings?.mpris_auto_proxy ?? true
        );
        const mprisStatus = liveMprisStatus ?? status?.mpris_status ?? null;
        let badgeLabel: string;
        let badgeStyle: Record<string, any>;
        if (!mprisEnabled) {
          badgeLabel = "Disabled";
          badgeStyle = { opacity: 0.6 };
        } else if (mprisStatus?.bus_registered && mprisStatus?.proxy_running) {
          badgeLabel = "Active (Bluetooth Ready)";
          badgeStyle = { color: "var(--deckify-accent, #1DB954)" };
        } else {
          badgeLabel = "D-Bus Active (mpris-proxy unavailable)";
          badgeStyle = { opacity: 0.8 };
        }

        return (
          <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 8 }}>
              <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", display: "flex", alignItems: "center", gap: 8, margin: 0 }}>
                <FaBluetooth /> {t("settings.mprisControls")}
              </h3>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  minWidth: 0,
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                  whiteSpace: "nowrap",
                  ...badgeStyle,
                }}
              >
                {badgeLabel}
              </span>
            </div>

            <Focusable flow-children="column" style={{ display: "flex", flexDirection: "column", gap: 4 }}>
              <ToggleField
                label={t("settings.enableMpris")}
                description="Register org.mpris.MediaPlayer2.deckify on the user session D-Bus for Bluetooth headsets, earbuds, and system media keys."
                checked={mprisEnabled}
                onChange={(v: boolean) => {
                  void updateSetting("mpris_enabled", v);
                  showToast(v ? "MPRIS2 media controls enabled" : "MPRIS2 media controls disabled");
                }}
              />
              {mprisEnabled && (
                <ToggleField
                  label={t("settings.autoStartMprisProxy")}
                  description="Automatically run BlueZ mpris-proxy in SteamOS GamepadUI so Bluetooth AVRCP headset buttons work out of the box."
                  checked={mprisAutoProxy}
                  onChange={(v: boolean) => {
                    void updateSetting("mpris_auto_proxy", v);
                    showToast(v ? "Auto mpris-proxy enabled" : "Auto mpris-proxy disabled");
                  }}
                />
              )}
            </Focusable>
          </div>
        );
      })()}

      {/* Backend Sleep Timer */}
      {isFeatureActive(effectiveFeatureStatuses, "sleep_timer") && (
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6, display: "flex", alignItems: "center", gap: 8 }}>
          <FaClock /> Backend Sleep Timer
        </h3>
        <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>
          Timer runs reliably in Python background even if Steam Deck goes into sleep/standby.
          {status?.sleep_timer?.active && (
            <b style={{ color: "var(--deckify-accent, #1DB954)", marginLeft: 6 }}>
              {status.sleep_timer.fading
                ? "Fading out..."
                : `Remaining: ${Math.ceil((status.sleep_timer.remaining_seconds || 0) / 60)} min`}
            </b>
          )}
        </p>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, marginBottom: 10 }}>
          {[15, 30, 45, 60].map((mins) => (
            <InteractiveRow
              key={mins}
              onClick={async () => {
                await backendSetSleepTimer(mins, status?.sleep_timer?.shutdown_on_finish || false, false);
                showToast(`Sleep timer set to ${mins} minutes`);
                refreshStatus();
              }}
              style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}
            >
              {mins}m
            </InteractiveRow>
          ))}
          <InteractiveRow
            onClick={async () => {
              await backendSetSleepTimer(null, false, true);
              showToast("Sleep timer: End of track");
              refreshStatus();
            }}
            style={{ padding: "8px 12px", fontSize: 11, fontWeight: 700 }}
          >
            End of Track
          </InteractiveRow>
          <InteractiveRow
            onClick={async () => {
              await backendSetSleepTimer(null, false, false);
              showToast("Sleep timer cancelled");
              refreshStatus();
            }}
            style={{ padding: "8px 12px", fontSize: 12 }}
          >
            Off
          </InteractiveRow>
        </Focusable>

        {/* Shutdown deck toggle */}
        <InteractiveRow
          onClick={async () => {
            const curShutdown = status?.sleep_timer?.shutdown_on_finish || false;
            const remaining = status?.sleep_timer?.active ? Math.ceil((status.sleep_timer.remaining_seconds || 0) / 60) : 30;
            await backendSetSleepTimer(remaining, !curShutdown, false);
            showToast(!curShutdown ? "Power off Deck enabled" : "Power off Deck disabled");
            refreshStatus();
          }}
          active={status?.sleep_timer?.shutdown_on_finish}
          style={{ justifyContent: "space-between", marginTop: 8 }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <FaPowerOff color={status?.sleep_timer?.shutdown_on_finish ? "var(--deckify-accent, #1DB954)" : "#888"} />
            <span style={{ fontSize: 13, fontWeight: 600 }}>Power off Steam Deck when timer finishes</span>
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, color: status?.sleep_timer?.shutdown_on_finish ? "var(--deckify-accent, #1DB954)" : "#888" }}>
            {status?.sleep_timer?.shutdown_on_finish ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        <div style={{ marginTop: 10 }}>
          <ToggleField
            label="Gentle Fade Out"
            description="Smoothly fade playback volume to 0% before pausing"
            checked={localSettings.sleep_timer_fade_enabled ?? status?.settings?.sleep_timer_fade_enabled ?? true}
            onChange={async (val: boolean) => {
              await updateSetting("sleep_timer_fade_enabled", val);
              showToast(val ? "Gentle fade out enabled" : "Gentle fade out disabled");
            }}
          />
          {(localSettings.sleep_timer_fade_enabled ?? status?.settings?.sleep_timer_fade_enabled ?? true) && (
            <SliderField
              label="Fade Out Duration (Seconds)"
              min={getSettingMeta("playback.sleep_timer_fade_duration")?.min ?? 5}
              max={getSettingMeta("playback.sleep_timer_fade_duration")?.max ?? 120}
              step={getSettingMeta("playback.sleep_timer_fade_duration")?.step ?? 5}
              showValue
              value={
                localSettings.sleep_timer_fade_duration ??
                status?.settings?.sleep_timer_fade_duration ??
                (getSettingMeta("playback.sleep_timer_fade_duration")?.default as number) ??
                30
              }
              onChange={async (val: number) => {
                const clamped = clampFromMeta("playback.sleep_timer_fade_duration", val);
                await updateSetting("sleep_timer_fade_duration", clamped);
              }}
            />
          )}
        </div>
      </div>
      )}

      {/* Smooth Audio Ducking Engine */}
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
          Smooth Audio Ducking Engine
        </h3>
        <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 12 }}>
          Fade music volume smoothly when games launch or during voice chat (Discord, Steam Voice).
        </p>
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.auto_ducking ?? true;
            await backendSetSetting("auto_ducking", !cur);
            showToast(!cur ? "Audio Ducking enabled" : "Audio Ducking disabled");
            refreshStatus();
          }}
          active={status?.settings?.auto_ducking ?? true}
          style={{ justifyContent: "space-between", marginBottom: (status?.settings?.auto_ducking ?? true) ? 14 : 0 }}
        >
          <span style={{ fontSize: 13, fontWeight: 600 }}>Game Audio Ducking</span>
          <span style={{ fontSize: 12, fontWeight: 700, color: (status?.settings?.auto_ducking ?? true) ? "var(--deckify-accent, #1DB954)" : "#888" }}>
            {(status?.settings?.auto_ducking ?? true) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>
        {(status?.settings?.auto_ducking ?? true) && (
          <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
            {/* Attenuation Mode: Proportional (-50%) vs Fixed Level (25%) */}
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.8, marginBottom: 6 }}>
                Attenuation Mode
              </div>
              <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8 }}>
                {[
                  { mode: "proportional", label: "Proportional (-50%)" },
                  { mode: "fixed", label: "Fixed Level (25%)" },
                ].map(({ mode, label }) => {
                  const currentMode = status?.settings?.ducking_mode || "proportional";
                  const isActive = currentMode === mode;
                  return (
                    <InteractiveRow
                      key={mode}
                      onClick={async () => {
                        await backendSetSetting("ducking_mode", mode);
                        showToast(`Ducking mode: ${label}`);
                        refreshStatus();
                      }}
                      active={isActive}
                      style={{ flex: 1, justifyContent: "center", fontSize: 12, fontWeight: 700 }}
                    >
                      {label}
                    </InteractiveRow>
                  );
                })}
              </Focusable>
              {(status?.settings?.ducking_mode || "proportional") === "proportional" ? (
                <div style={{ marginTop: 10 }}>
                  <SliderField
                    label="Attenuation Percentage"
                    min={getSettingMeta("audio.ducking_proportional_pct")?.min ?? 10}
                    max={getSettingMeta("audio.ducking_proportional_pct")?.max ?? 90}
                    step={getSettingMeta("audio.ducking_proportional_pct")?.step ?? 5}
                    showValue
                    value={
                      localSettings.ducking_proportional_pct ??
                      status?.settings?.ducking_proportional_pct ??
                      (getSettingMeta("audio.ducking_proportional_pct")?.default as number) ??
                      50
                    }
                    onChange={async (val: number) => {
                      const clamped = clampFromMeta("audio.ducking_proportional_pct", val);
                      await updateSetting("ducking_proportional_pct", clamped);
                    }}
                  />
                </div>
              ) : (
                <div style={{ marginTop: 10 }}>
                  <SliderField
                    label="Fixed Target Volume (%)"
                    min={getSettingMeta("audio.auto_ducking_volume")?.min ?? 0}
                    max={getSettingMeta("audio.auto_ducking_volume")?.max ?? 100}
                    step={getSettingMeta("audio.auto_ducking_volume")?.step ?? 5}
                    showValue
                    value={localSettings.auto_ducking_volume ?? status?.settings?.auto_ducking_volume ?? (getSettingMeta("audio.auto_ducking_volume")?.default as number) ?? 30}
                    onChange={async (val: number) => {
                      const clamped = clampFromMeta("audio.auto_ducking_volume", val);
                      await updateSetting("auto_ducking_volume", clamped);
                    }}
                  />
                </div>
              )}
            </div>

            {/* Fade Down Speed (0.5s - 3.0s) */}
            <SliderField
              label="Fade Down Speed (s)"
              min={getSettingMeta("audio.duck_fade_down_duration")?.min ?? 0.5}
              max={getSettingMeta("audio.duck_fade_down_duration")?.max ?? 3.0}
              step={getSettingMeta("audio.duck_fade_down_duration")?.step ?? 0.1}
              showValue
              value={localSettings.duck_fade_down_duration ?? status?.settings?.duck_fade_down_duration ?? (getSettingMeta("audio.duck_fade_down_duration")?.default as number) ?? 1.0}
              onChange={async (val: number) => {
                const clamped = clampFromMeta("audio.duck_fade_down_duration", Math.round(val * 10) / 10, false);
                await updateSetting("duck_fade_down_duration", clamped);
              }}
            />

            {/* Fade Up Speed (0.5s - 3.0s) */}
            <SliderField
              label="Fade Up Speed (s)"
              min={getSettingMeta("audio.duck_fade_up_duration")?.min ?? 0.5}
              max={getSettingMeta("audio.duck_fade_up_duration")?.max ?? 3.0}
              step={getSettingMeta("audio.duck_fade_up_duration")?.step ?? 0.1}
              showValue
              value={localSettings.duck_fade_up_duration ?? status?.settings?.duck_fade_up_duration ?? (getSettingMeta("audio.duck_fade_up_duration")?.default as number) ?? 1.5}
              onChange={async (val: number) => {
                const clamped = clampFromMeta("audio.duck_fade_up_duration", Math.round(val * 10) / 10, false);
                await updateSetting("duck_fade_up_duration", clamped);
              }}
            />

            {/* Voice Chat Ducking Toggle */}
            <InteractiveRow
              onClick={async () => {
                const cur = status?.settings?.voice_ducking_enabled ?? true;
                await backendSetSetting("voice_ducking_enabled", !cur);
                showToast(!cur ? "Voice Chat Ducking enabled" : "Voice Chat Ducking disabled");
                refreshStatus();
              }}
              active={status?.settings?.voice_ducking_enabled ?? true}
              style={{ justifyContent: "space-between" }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>Voice Chat Ducking (Discord / Steam Voice)</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: (status?.settings?.voice_ducking_enabled ?? true) ? "var(--deckify-accent, #1DB954)" : "#888" }}>
                {(status?.settings?.voice_ducking_enabled ?? true) ? "ON" : "OFF"}
              </span>
            </InteractiveRow>

            {/* Silence Hold Delay (0.5s - 3.0s) */}
            {(status?.settings?.voice_ducking_enabled ?? true) && (
              <SliderField
                label="Silence Hold Delay (s)"
                min={getSettingMeta("audio.voice_ducking_hold_delay")?.min ?? 0.5}
                max={getSettingMeta("audio.voice_ducking_hold_delay")?.max ?? 3.0}
                step={getSettingMeta("audio.voice_ducking_hold_delay")?.step ?? 0.1}
                showValue
                value={localSettings.voice_ducking_hold_delay ?? status?.settings?.voice_ducking_hold_delay ?? (getSettingMeta("audio.voice_ducking_hold_delay")?.default as number) ?? 1.2}
                onChange={async (val: number) => {
                  const clamped = clampFromMeta("audio.voice_ducking_hold_delay", Math.round(val * 10) / 10, false);
                  await updateSetting("voice_ducking_hold_delay", clamped);
                }}
              />
            )}
          </div>
        )}
      </div>

      {/* UI Language (I18N-01, D-16) */}
      <div
        data-testid="ui-language-section"
        style={{
          marginBottom: 20,
          padding: 14,
          borderRadius: 10,
          background: "var(--deckify-surface, rgba(255,255,255,0.04))",
        }}
      >
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
          {t("settings.uiLanguage")}
        </h3>
        <p style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 10 }}>
          {t("settings.uiLanguageDesc")}
        </p>
        <DropdownItem
          data-testid="ui-language-dropdown"
          label={t("settings.uiLanguage")}
          rgOptions={uiLanguageOptions}
          selectedOption={currentUiLang}
          onChange={(opt: { data: string }) => {
            const nextLang = opt.data as UiLanguageSetting;
            setUiLanguage(nextLang);
            void updateSetting("ui_language", nextLang);
          }}
        />
      </div>

      {/* Accent Theme (THEME-01) */}
      {renderAccentThemeCard(
        (localSettings.accent_theme ?? status?.settings?.accent_theme ?? "spotify_green") as AccentThemeMode,
        handleSelectAccentTheme
      )}

      {/* Handheld Battery Eco-Mode (ECO-01) */}
      {isFeatureActive(effectiveFeatureStatuses, "eco") && renderEcoModeCard({
        ecoStatus: effectiveEcoStatus,
        ecoEnabled: Boolean(localSettings.eco_mode_enabled ?? status?.settings?.eco_mode_enabled ?? true),
        timeoutMinutes: Number(localSettings.eco_timeout_minutes ?? status?.settings?.eco_timeout_minutes ?? 15),
        sleepSpotifyClient: Boolean(
          localSettings.eco_sleep_spotify_client ?? status?.settings?.eco_sleep_spotify_client ?? false
        ),
        onUpdateSetting: (key, val) => {
          void handlePhase21Setting(key, val);
        },
      })}

      {/* TV Split-View & PipeWire Spectrum Visualizer (TV-01 / TV-02) */}
      <TvSettingsCard
        autoActivateMode={
          ((localSettings.tv_auto_activate_mode ??
            status?.settings?.tv_auto_activate_mode ??
            "off") as TvAutoActivateMode)
        }
        visualizerEnabled={Boolean(
          localSettings.tv_visualizer_enabled ?? status?.settings?.tv_visualizer_enabled ?? true
        )}
        visualizerStyle={
          ((localSettings.tv_visualizer_style ??
            status?.settings?.tv_visualizer_style ??
            "left_bars") as TvVisualizerStyle)
        }
        burnInGuardEnabled={Boolean(
          localSettings.tv_burnin_guard_enabled ?? status?.settings?.tv_burnin_guard_enabled ?? false
        )}
        tvConnected={Boolean(status?.tv_context?.is_tv_connected)}
        hardwareLabel={status?.tv_context?.hardware_label}
        onUpdateSetting={(key, val) => {
          void handlePhase21Setting(key, val);
        }}
      />

      {/* In-Game Mini Overlay HUD */}
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
          In-Game Mini Overlay (HUD)
        </h3>
        <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>
          Display a compact Now Playing overlay badge while gaming.
        </p>
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.overlay_enabled || false;
            await backendSetSetting("overlay_enabled", !cur);
            showToast(!cur ? "Overlay HUD enabled" : "Overlay HUD disabled");
            refreshStatus();
          }}
          active={status?.settings?.overlay_enabled}
          style={{ justifyContent: "space-between", marginBottom: status?.settings?.overlay_enabled ? 10 : 0 }}
        >
          <span style={{ fontSize: 13, fontWeight: 600 }}>Mini Overlay HUD</span>
          <span style={{ fontSize: 12, fontWeight: 700, color: status?.settings?.overlay_enabled ? "var(--deckify-accent, #1DB954)" : "#888" }}>
            {status?.settings?.overlay_enabled ? "ON" : "OFF"}
          </span>
        </InteractiveRow>
        {status?.settings?.overlay_enabled && (
          <>
            <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, marginTop: 8 }}>
              {["top-left", "top-right", "bottom-left", "bottom-right"].map((pos) => (
                <InteractiveRow
                  key={pos}
                  onClick={async () => {
                    await backendSetSetting("overlay_position", pos);
                    showToast(`Overlay position: ${pos}`);
                    refreshStatus();
                  }}
                  active={(status?.settings?.overlay_position || "top-right") === pos}
                  style={{ flex: 1, justifyContent: "center", fontSize: 11, fontWeight: 700, textTransform: "capitalize", padding: "6px" }}
                >
                  {pos.replace("-", " ")}
                </InteractiveRow>
              ))}
            </Focusable>

            {/* Auto-Hide Toggle */}
            <InteractiveRow
              onClick={async () => {
                const cur = status?.settings?.overlay_autohide || false;
                const autoHideSec = status?.settings?.overlay_autohide_duration_s ?? 6;
                await backendSetSetting("overlay_autohide", !cur);
                showToast(!cur ? `Auto-hide enabled (${autoHideSec}s)` : "Auto-hide disabled (Permanent)");
                refreshStatus();
              }}
              active={status?.settings?.overlay_autohide}
              style={{ justifyContent: "space-between", marginTop: 10 }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>
                Auto-Hide Overlay ({status?.settings?.overlay_autohide_duration_s ?? 6}s)
              </span>
              <span style={{ fontSize: 12, fontWeight: 700, color: status?.settings?.overlay_autohide ? "var(--deckify-accent, #1DB954)" : "#888" }}>
                {status?.settings?.overlay_autohide ? "ON" : "OFF"}
              </span>
            </InteractiveRow>

            {/* Show Progress Bar Toggle */}
            <InteractiveRow
              onClick={async () => {
                const cur = status?.settings?.overlay_show_progress || false;
                await backendSetSetting("overlay_show_progress", !cur);
                showToast(!cur ? "Progress line enabled" : "Progress line disabled");
                refreshStatus();
              }}
              active={status?.settings?.overlay_show_progress}
              style={{ justifyContent: "space-between", marginTop: 8 }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>Show Progress Bar (2px)</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: status?.settings?.overlay_show_progress ? "var(--deckify-accent, #1DB954)" : "#888" }}>
                {status?.settings?.overlay_show_progress ? "ON" : "OFF"}
              </span>
            </InteractiveRow>

            {/* Overlay Lyrics Toggle */}
            <InteractiveRow
              onClick={async () => {
                const cur = localSettings.overlay_lyrics_enabled ?? status?.settings?.overlay_lyrics_enabled ?? false;
                showToast(!cur ? "Overlay lyrics enabled" : "Overlay lyrics disabled");
                await updateSetting("overlay_lyrics_enabled", !cur);
              }}
              active={localSettings.overlay_lyrics_enabled ?? status?.settings?.overlay_lyrics_enabled}
              style={{ justifyContent: "space-between", marginTop: 8, marginBottom: 8 }}
            >
              <span style={{ fontSize: 13, fontWeight: 600 }}>Overlay Lyrics</span>
              <span style={{ fontSize: 12, fontWeight: 700, color: (localSettings.overlay_lyrics_enabled ?? status?.settings?.overlay_lyrics_enabled) ? "var(--deckify-accent, #1DB954)" : "#888" }}>
                {(localSettings.overlay_lyrics_enabled ?? status?.settings?.overlay_lyrics_enabled) ? "ON" : "OFF"}
              </span>
            </InteractiveRow>

            {/* Auto-Hide Duration Slider */}
            <SliderField
              label="Auto-Hide Duration (Seconds)"
              min={getSettingMeta("overlay.overlay_autohide_duration_s")?.min ?? 3}
              max={getSettingMeta("overlay.overlay_autohide_duration_s")?.max ?? 15}
              step={getSettingMeta("overlay.overlay_autohide_duration_s")?.step ?? 1}
              showValue
              value={localSettings.overlay_autohide_duration_s ?? status?.settings?.overlay_autohide_duration_s ?? (getSettingMeta("overlay.overlay_autohide_duration_s")?.default as number) ?? 6}
              onChange={async (val: number) => {
                const clamped = clampFromMeta("overlay.overlay_autohide_duration_s", val);
                await updateSetting("overlay_autohide_duration_s", clamped);
              }}
            />

            {/* Lyrics Latency Offset Slider */}
            <SliderField
              label="Lyrics Latency Offset (ms)"
              min={getSettingMeta("overlay.overlay_lyrics_offset_ms")?.min ?? -2000}
              max={getSettingMeta("overlay.overlay_lyrics_offset_ms")?.max ?? 2000}
              step={getSettingMeta("overlay.overlay_lyrics_offset_ms")?.step ?? 50}
              showValue
              value={localSettings.overlay_lyrics_offset_ms ?? status?.settings?.overlay_lyrics_offset_ms ?? (getSettingMeta("overlay.overlay_lyrics_offset_ms")?.default as number) ?? 0}
              onChange={async (val: number) => {
                const clamped = clampFromMeta("overlay.overlay_lyrics_offset_ms", val);
                await updateSetting("overlay_lyrics_offset_ms", clamped);
              }}
            />
          </>
        )}

        {/* Romanize CJK Lyrics Toggle */}
        <InteractiveRow
          onClick={async () => {
            const cur = localSettings.romanize_lyrics_enabled ?? status?.settings?.romanize_lyrics_enabled ?? false;
            showToast(!cur ? "CJK lyric romanization enabled" : "CJK lyric romanization disabled");
            await updateSetting("romanize_lyrics_enabled", !cur);
          }}
          active={localSettings.romanize_lyrics_enabled ?? status?.settings?.romanize_lyrics_enabled}
          style={{ justifyContent: "space-between", minHeight: 44, marginTop: 8, marginBottom: 4 }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Romanize CJK Lyrics</span>
            <span style={{ fontSize: 11, opacity: 0.6 }}>
              Display Romaji (Japanese), Revised Romanization (Korean), or Pinyin (Chinese) beneath CJK lyrics.
            </span>
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, color: (localSettings.romanize_lyrics_enabled ?? status?.settings?.romanize_lyrics_enabled) ? "var(--deckify-accent, #1DB954)" : "#888" }}>
            {(localSettings.romanize_lyrics_enabled ?? status?.settings?.romanize_lyrics_enabled) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {/* Romanization Display Style */}
        <div style={{ fontSize: 12, fontWeight: 700, opacity: 0.75, marginTop: 8, marginBottom: 6 }}>
          Romanization Display
        </div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, marginBottom: 8 }}>
          {(
            [
              { id: "dual", label: "Dual-Line" },
              { id: "romanized_only", label: "Romanized Only" },
            ] as const
          ).map((opt) => {
            const curStyle = localSettings.romanize_display_style ?? status?.settings?.romanize_display_style ?? "dual";
            const isSelected = curStyle === opt.id;
            return (
              <InteractiveRow
                key={opt.id}
                active={isSelected}
                onClick={() => updateSetting("romanize_display_style", opt.id)}
                style={{
                  minHeight: 36,
                  padding: "8px 12px",
                  fontSize: 12,
                  fontWeight: 700,
                  borderRadius: 12,
                  color: isSelected ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.85)",
                  background: isSelected ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.2)" : "rgba(255,255,255,0.08)",
                }}
              >
                {opt.label}
              </InteractiveRow>
            );
          })}
        </Focusable>

        {/* Romanize In-Game Overlay Toggle */}
        <InteractiveRow
          onClick={async () => {
            const cur = localSettings.romanize_overlay_enabled ?? status?.settings?.romanize_overlay_enabled ?? false;
            showToast(!cur ? "Overlay romanization enabled" : "Overlay romanization disabled");
            await updateSetting("romanize_overlay_enabled", !cur);
          }}
          active={localSettings.romanize_overlay_enabled ?? status?.settings?.romanize_overlay_enabled}
          style={{ justifyContent: "space-between", minHeight: 44, marginBottom: 8 }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span style={{ fontSize: 13, fontWeight: 600 }}>Romanize In-Game Overlay</span>
            <span style={{ fontSize: 11, opacity: 0.6 }}>
              Show romanized lyrics inside the compact in-game HUD overlay.
            </span>
          </div>
          <span style={{ fontSize: 12, fontWeight: 700, color: (localSettings.romanize_overlay_enabled ?? status?.settings?.romanize_overlay_enabled) ? "var(--deckify-accent, #1DB954)" : "#888" }}>
            {(localSettings.romanize_overlay_enabled ?? status?.settings?.romanize_overlay_enabled) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {/* Clear Lyrics Cache */}
        <DialogButton
          onClick={async () => {
            try {
              const res = await backendClearLyricsCache();
              if (res.ok) {
                showToast("Lyrics cache cleared.");
              } else {
                showToast("Failed to clear lyrics cache — check filesystem permissions.");
              }
            } catch {
              showToast("Failed to clear lyrics cache — check filesystem permissions.");
            }
          }}
          style={{
            width: "auto",
            minWidth: "auto",
            minHeight: 44,
            marginTop: 4,
            padding: "8px 14px",
            display: "inline-flex",
            alignItems: "center",
            gap: 8,
          }}
        >
          <FaTrashAlt size={12} />
          Clear Lyrics Cache
        </DialogButton>
      </div>

      {/* Toasts & Gamepad Quick Chords */}
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
          Notifications & Controller Shortcuts
        </h3>

        {/* Track Change Toasts */}
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.toast_enabled ?? true;
            await backendSetSetting("toast_enabled", !cur);
            showToast(!cur ? "Track change toasts enabled" : "Track change toasts disabled");
            refreshStatus();
          }}
          active={status?.settings?.toast_enabled ?? true}
          style={{ justifyContent: "space-between", marginBottom: 8 }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Track Change Notifications</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Shows a brief Steam toast whenever the song changes</div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: (status?.settings?.toast_enabled ?? true) ? "var(--deckify-accent, #1DB954)" : "#888",
            }}
          >
            {(status?.settings?.toast_enabled ?? true) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {/* Notification Sound */}
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.toast_sound_enabled ?? false;
            await backendSetSetting("toast_sound_enabled", !cur);
            showToast(!cur ? "Notification sound enabled" : "Notification sound muted");
            refreshStatus();
          }}
          active={status?.settings?.toast_sound_enabled ?? false}
          style={{ justifyContent: "space-between", marginBottom: 8 }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Notification Sound</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Play subtle notification chime on track change (scales with Deckify volume)</div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: (status?.settings?.toast_sound_enabled ?? false) ? "var(--deckify-accent, #1DB954)" : "#888",
            }}
          >
            {(status?.settings?.toast_sound_enabled ?? false) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {/* Notification / Banner Corner */}
        <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.85, marginTop: 4 }}>
          Notification / Banner Corner
        </div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, marginTop: 6, marginBottom: 10 }}>
          {["top-left", "top-right", "bottom-left", "bottom-right"].map((pos) => (
            <InteractiveRow
              key={pos}
              onClick={async () => {
                await updateSetting("silent_banner_position", pos);
                showToast(`Notification corner: ${pos}`);
              }}
              active={
                (localSettings.silent_banner_position ??
                  status?.settings?.silent_banner_position ??
                  "top-right") === pos
              }
              style={{
                flex: 1,
                justifyContent: "center",
                fontSize: 11,
                fontWeight: 700,
                textTransform: "capitalize",
                padding: "6px",
              }}
            >
              {pos.replace("-", " ")}
            </InteractiveRow>
          ))}
        </Focusable>

        {/* Gamepad Quick Chords */}
        <InteractiveRow
          onClick={async () => {
            const cur = status?.settings?.gamepad_chords_enabled ?? true;
            await backendSetSetting("gamepad_chords_enabled", !cur);
            showToast(!cur ? "Gamepad chords enabled" : "Gamepad chords disabled");
            refreshStatus();
          }}
          active={status?.settings?.gamepad_chords_enabled ?? true}
          style={{ justifyContent: "space-between" }}
        >
          <div>
            <div style={{ fontSize: 13, fontWeight: 600 }}>Gamepad Quick Chords</div>
            <div style={{ fontSize: 11, opacity: 0.6 }}>Hold STEAM or (...) + D-Pad: Left/Right (Skip), Up/Down (Volume), A (Play/Pause)</div>
          </div>
          <span
            style={{
              fontSize: 12,
              fontWeight: 700,
              color: (status?.settings?.gamepad_chords_enabled ?? true) ? "var(--deckify-accent, #1DB954)" : "#888",
            }}
          >
            {(status?.settings?.gamepad_chords_enabled ?? true) ? "ON" : "OFF"}
          </span>
        </InteractiveRow>

        {isFeatureActive(effectiveFeatureStatuses, "input_chords") && (
          <>
            <ToggleField
              label={t("settings.desktopChordsOptIn")}
              description={t("settings.desktopChordsOptInDesc")}
              checked={Boolean(
                localSettings.desktop_chords_opt_in ??
                  status?.settings?.desktop_chords_opt_in ??
                  false
              )}
              onChange={(val: boolean) => {
                void updateSetting("desktop_chords_opt_in", val);
              }}
            />
            <ChordBindingsCard
              silentBannerEnabled={
                localSettings.silent_banner_enabled ?? status?.settings?.silent_banner_enabled ?? true
              }
              chordsEnabled={
                localSettings.gamepad_chords_enabled ?? status?.settings?.gamepad_chords_enabled ?? true
              }
              bindings={currentChordBindings}
              onToggleSilentBanner={async (val: boolean) => {
                showToast(val ? "Silent HUD banner enabled" : "Silent HUD banner disabled");
                await updateSetting("silent_banner_enabled", val);
              }}
              onSaveBindings={handleSaveChordBindings}
            />
          </>
        )}
      </div>

      {/* Offline & Travel Mode + Storage & Offline Downloads Manager */}
      <OfflineTravelSection
        travelModeEnabled={Boolean(travelModeEnabled ?? localSettings.travel_mode_enabled ?? status?.travel_mode_enabled ?? false)}
        travelModeAutoEnabled={Boolean(travelModeAutoEnabled ?? localSettings.travel_mode_auto_enabled ?? status?.settings?.travel_mode_auto_enabled ?? true)}
        travelModeShowWhenOnline={Boolean(localSettings.travel_mode_show_when_online ?? status?.settings?.travel_mode_show_when_online ?? false)}
        offlineMinFreeGb={Number(offlineMinFreeGb ?? localSettings.offline_min_free_gb ?? status?.settings?.offline_min_free_gb ?? 3.0)}
        offlineStoragePath={String(offlineStoragePath ?? localSettings.offline_storage_path ?? status?.settings?.offline_storage_path ?? "~/.local/share/spotify")}
        cacheQuotaMb={Number(
          localSettings.cache_quota_mb ??
            status?.settings?.cache_quota_mb ??
            (getSettingMeta("features.cache_quota_mb")?.default as number) ??
            500
        )}
        onToggleTravelMode={onToggleTravelMode}
        onUpdateSetting={updateSetting}
        onReloadOfflineDownloads={onReloadOfflineDownloads}
        showToast={showToast}
        refreshStatus={refreshStatus}
      />

      {/* Deck Wrapped Listening Stats & Profile Backup */}
      {isFeatureActive(effectiveFeatureStatuses, "stats") && (
        <>
          <div style={{ marginBottom: 20, padding: "12px 16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
            <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 6px 0" }}>
              Deck Wrapped Listening Stats
            </h3>
            <ToggleField
              label="Track Deck Wrapped Listening Stats"
              description="Record local listening time and game pairings on this device. Pausing keeps existing stats until you choose Reset Stats."
              checked={localSettings.stats_tracking_enabled ?? status?.settings?.stats_tracking_enabled ?? true}
              onChange={async (val: boolean) => {
                showToast(val ? "Deck Wrapped tracking enabled" : "Deck Wrapped tracking paused");
                await updateSetting("stats_tracking_enabled", val);
              }}
            />
            <div style={{ display: "flex", justifyContent: "flex-end", marginTop: 8 }}>
              <DeckifyPillButton
                data-testid="open-reset-stats-btn"
                onClick={() => setShowResetStatsModal(true)}
                style={{
                  padding: "8px 16px",
                  fontSize: 12,
                  background: "rgba(255, 85, 85, 0.2)",
                  color: "#FF5555",
                  border: "1px solid rgba(255, 85, 85, 0.5)",
                }}
              >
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
                  const res = await backendResetListeningStats();
                  if (res?.ok) {
                    setShowResetStatsModal(false);
                    showToast("Listening stats reset");
                  } else {
                    showToast(res?.error || "Failed to reset listening stats");
                  }
                } catch {
                  showToast("Failed to reset listening stats");
                }
                setResettingStats(false);
              }}
            />
          )}
        </>
      )}

      {isFeatureActive(effectiveFeatureStatuses, "backup") && (
        <BackupManagerCard refreshStatus={refreshStatus} showToast={showToast} />
      )}

      <PrivacyDiagnosticsCard refreshStatus={refreshStatus} showToast={showToast} />

      {/* Controller & Trigger Navigation */}
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
          Controller & Trigger Navigation
        </h3>
        <ToggleField
          label="L2/R2 Trigger Navigation"
          description="Use L2/R2 triggers to seek in Now Playing/Lyrics and jump pages in lists"
          checked={localSettings.trigger_nav_enabled ?? status?.settings?.trigger_nav_enabled ?? true}
          onChange={async (val: boolean) => {
            showToast(val ? "L2/R2 trigger navigation enabled" : "L2/R2 trigger navigation disabled");
            await updateSetting("trigger_nav_enabled", val);
          }}
        />
        <ToggleField
          label="Controller Hint Bar"
          description="Show context-aware controller button hints in the modal footer"
          checked={localSettings.show_controller_hints ?? status?.settings?.show_controller_hints ?? true}
          onChange={async (val: boolean) => {
            await updateSetting("show_controller_hints", val);
          }}
        />
        <SliderField
          label="Seek Step (Seconds)"
          min={getSettingMeta("chords.trigger_seek_seconds")?.min ?? 5}
          max={getSettingMeta("chords.trigger_seek_seconds")?.max ?? 60}
          step={getSettingMeta("chords.trigger_seek_seconds")?.step ?? 5}
          showValue
          value={localSettings.trigger_seek_seconds ?? status?.settings?.trigger_seek_seconds ?? (getSettingMeta("chords.trigger_seek_seconds")?.default as number) ?? 10}
          onChange={async (val: number) => {
            const clamped = clampFromMeta("chords.trigger_seek_seconds", val);
            await updateSetting("trigger_seek_seconds", clamped);
          }}
        />
        <SliderField
          label="Library Page Jump (Items)"
          min={getSettingMeta("chords.trigger_page_size")?.min ?? 5}
          max={getSettingMeta("chords.trigger_page_size")?.max ?? 50}
          step={getSettingMeta("chords.trigger_page_size")?.step ?? 5}
          showValue
          value={localSettings.trigger_page_size ?? status?.settings?.trigger_page_size ?? (getSettingMeta("chords.trigger_page_size")?.default as number) ?? 15}
          onChange={async (val: number) => {
            const clamped = clampFromMeta("chords.trigger_page_size", val);
            await updateSetting("trigger_page_size", clamped);
          }}
        />
      </div>

      {/* Modules / Advanced (FeatureRegistry Kill-Switches) */}
      <div
        data-testid="modules-advanced-card"
        style={{ marginBottom: 24, padding: "16px", borderRadius: 10, background: "rgba(255,255,255,0.04)" }}
      >
        <h3 style={{ fontSize: 16, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 8px 0" }}>
          Modules / Advanced
        </h3>
        {effectiveFeatureStatuses.length === 0 ? (
          <div data-testid="modules-empty-state" style={{ padding: "8px 0" }}>
            <div style={{ fontSize: 14, fontWeight: 700, marginBottom: 4 }}>No Optional Modules Registered</div>
            <div style={{ fontSize: 14, opacity: 0.72, lineHeight: 1.5 }}>
              FeatureRegistry did not report any optional modules. Restart Decky Loader or check plugin logs if this persists.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {effectiveFeatureStatuses.map((entry) => {
              const label = entry.label || OPTIONAL_FEATURE_LABELS[entry.feature_id] || entry.feature_id;
              return (
                <div key={entry.feature_id} data-testid={`module-row-${entry.feature_id}`}>
                  <ToggleField
                    label={label}
                    description={
                      entry.quarantined
                        ? `Module Quarantined: ${label} encountered an error and was disabled for this session. Core playback is unaffected. Toggle off and on to retry.`
                        : entry.running
                        ? "Running"
                        : entry.enabled
                        ? "Enabled (Standby)"
                        : "Disabled"
                    }
                    checked={Boolean(entry.enabled)}
                    onChange={(val: boolean) => void handleToggleFeature(entry.feature_id, val)}
                  />
                  {entry.quarantined && (
                    <div
                      data-testid={`module-quarantine-${entry.feature_id}`}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 4,
                        marginTop: 4,
                        marginBottom: 8,
                        paddingLeft: 4,
                      }}
                    >
                      <span
                        style={{
                          alignSelf: "flex-start",
                          fontSize: 12,
                          fontWeight: 700,
                          color: "#FF5555",
                          background: "rgba(255, 85, 85, 0.2)",
                          border: "1px solid rgba(255, 85, 85, 0.5)",
                          padding: "4px 8px",
                          borderRadius: 999,
                        }}
                      >
                        Quarantined (Session)
                      </span>
                      {entry.last_error && (
                        <div style={{ fontSize: 12, color: "#FF5555", opacity: 0.9, lineHeight: 1.4 }}>
                          {entry.last_error}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Steam Menu Position */}
      <div style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "rgba(255,255,255,0.04)" }}>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", marginBottom: 6 }}>
          Steam Main Menu Position
        </h3>
        <p style={{ fontSize: 12, opacity: 0.6, marginBottom: 10 }}>
          Customize where Deckify appears in the Steam Side Menu (1 = top, 9 = bottom).
        </p>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6 }}>
          {[1, 2, 3, 4, 5, 6, 7, 8, 9].map((pos) => (
            <InteractiveRow
              key={pos}
              onClick={() => {
                setSteamMenuPos(pos);
                try {
                  localStorage.setItem("DECKIFY_MENU_POSITION", String(pos));
                } catch {}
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
    </div>
  );
};
