import { FC, RefObject, useState, useEffect, useCallback, useRef } from "react";
import { DropdownItem, Focusable } from "@decky/ui";
import { addEventListener, removeEventListener } from "@decky/api";
import { rpcClient } from "../../core/rpcClient";
import { ActiveGameOverrideInfo, AudioSinkInfo, BluetoothAudioProfile, EcoStatusInfo, EqualizerPreset, FeatureStatus, MprisStatusInfo, OfflineDownloadItem, ResilienceStatusInfo, StatusResponse, normalizeFeatureStatuses } from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
import { setUiLanguage, SUPPORTED_LOCALES, type UiLanguageSetting, useTranslation } from "../../i18n";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import { LOCALE_LABELS, getSettingMeta } from "./settingsCardHelpers";

import { useSettingsEqState } from "./settingsAudioCards";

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
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onCancelRef.current = onCancel;
  }, [onCancel]);
  useEffect(() => {
    previousFocusRef.current =
      /* v8 ignore start -- SSR/non-browser guard */
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
      /* v8 ignore stop -- end SSR/non-browser guard */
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
        onCancelRef.current();
      }
    };
    /* v8 ignore start -- SSR/non-browser guard */
    if (typeof window !== "undefined") window.addEventListener("keydown", onKeyDown, true);
    /* v8 ignore stop -- end SSR/non-browser guard */
    return () => {
      if (typeof cancelAnimationFrame === "function" && rafId) cancelAnimationFrame(rafId);
      /* v8 ignore start -- SSR/non-browser guard */
      if (typeof window !== "undefined") window.removeEventListener("keydown", onKeyDown, true);
      /* v8 ignore stop -- end SSR/non-browser guard */
      previousFocusRef.current?.focus?.();
      previousFocusRef.current = null;
    };
  }, [modalRef]);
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

export interface OutboxStateView {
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
  const isSyncingOutboxRef = useRef(false);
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
    if (isSyncingOutboxRef.current) return;
    isSyncingOutboxRef.current = true;
    setIsSyncingOutbox(true);
    try {
      const res = await action();
      /* v8 ignore start -- defensive guard when errorMsg is omitted */
      if (res?.ok) opts.showToast(successMsg(res));
      /* v8 ignore stop -- end defensive guard when errorMsg is omitted */
      else if (errorMsg) opts.showToast(res?.error || errorMsg);
      await reload();
      if (refreshAfter) opts.refreshStatus();
    } catch {
      /* v8 ignore start -- defensive fallback toast when errorMsg is empty */
      opts.showToast(errorMsg || "Offline queue action failed");
      /* v8 ignore stop -- end defensive fallback toast when errorMsg is empty */
    } finally {
      isSyncingOutboxRef.current = false;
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

function useBtProfileHandlers(loadBtProfiles: () => Promise<void>, showToast: (msg: string) => void) {
  const handleSaveCurrentBtProfile = useCallback(async (sinkName: string, displayName: string) => {
    try {
      const res = await rpcClient.saveCurrentBtDeviceProfile(sinkName, displayName);
      if (res && res.ok !== false) { showToast(`Saved Bluetooth profile: ${displayName}`); await loadBtProfiles(); }
      else showToast("Failed to save Bluetooth profile");
    } catch { showToast("Failed to save Bluetooth profile"); }
  }, [loadBtProfiles, showToast]);
  const handleDeleteBtProfile = useCallback(async (prefix: string) => {
    try {
      const res = await rpcClient.deleteBtAudioProfile(prefix);
      if (res && res.ok !== false) { showToast(`Deleted Bluetooth profile: ${prefix}`); await loadBtProfiles(); }
      else showToast("Failed to delete Bluetooth profile");
    } catch { showToast("Failed to delete Bluetooth profile"); }
  }, [loadBtProfiles, showToast]);
  return { handleSaveCurrentBtProfile, handleDeleteBtProfile };
}

function useSettingsRemoteLoaders() {
  const [audioSinks, setAudioSinks] = useState<AudioSinkInfo[]>([]);
  const [btProfiles, setBtProfiles] = useState<BluetoothAudioProfile[]>([]);
  const [officialClientStatus, setOfficialClientStatus] = useState<{ running: boolean; logged_in: boolean } | null>(null);

  const loadAudioSinks = useCallback(async () => {
    try { const res = await rpcClient.getAudioSinks(); if (res.ok && res.sinks) setAudioSinks(res.sinks); }
    catch (err) { console.debug("[SettingsTab] Failed to load audio sinks:", err); }
  }, []);
  const loadBtProfiles = useCallback(async () => {
    try {
      const res = await rpcClient.getBtAudioProfiles();
      if (res && res.ok !== false && Array.isArray(res.profiles)) setBtProfiles(res.profiles as BluetoothAudioProfile[]);
    } catch (err) { console.debug("[SettingsTab] Failed to load BT audio profiles:", err); }
  }, []);
  const checkOfficialClient = useCallback(async () => {
    try { const res = await rpcClient.getSpotifyClientAuthStatus(); if (res.ok) setOfficialClientStatus({ running: Boolean(res.running), logged_in: Boolean(res.logged_in) }); }
    catch (err) { console.debug("[SettingsTab] Failed to check official client:", err); }
  }, []);

  useEffect(() => { void loadAudioSinks(); void loadBtProfiles(); void checkOfficialClient(); }, [loadAudioSinks, loadBtProfiles, checkOfficialClient]);
  return { audioSinks, btProfiles, officialClientStatus, loadAudioSinks, loadBtProfiles, checkOfficialClient };
}

export function useSettingsTabController(props: SettingsTabProps) {
  const { status, ecoStatus, refreshStatus, showToast, featureStatuses, onFeatureToggled } = props;
  const { featureStatuses: effectiveFeatureStatuses, setFeatureStatuses: setEffectiveFeatureStatuses } = useFeatureStatuses(featureStatuses);
  const { audioSinks, btProfiles, officialClientStatus, loadAudioSinks, loadBtProfiles, checkOfficialClient } = useSettingsRemoteLoaders();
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
        /* v8 ignore start -- optimistic quarantine state when disabling feature */
        nextStatuses = effectiveFeatureStatuses.map((item) => item.feature_id === featureId ? { ...item, ...(res?.status ?? {}), enabled, quarantined: enabled ? false : item.quarantined } : item);
        /* v8 ignore stop -- end optimistic quarantine state when disabling feature */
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

  const handlePhase21Setting = updateSetting;

  /* v8 ignore start -- import.meta.env.DEV/dev_mode fallback chain */
  const isDevMode = Boolean((import.meta as unknown as { env?: Record<string, unknown> })?.env?.DEV) || localSettings.dev_mode === true || (status?.settings as SettingsMap | undefined)?.dev_mode === true;
  /* v8 ignore stop -- end import.meta.env.DEV/dev_mode fallback chain */
  const deprecationWarnings = useDeprecationWarnings(isDevMode);
  const { handleSaveCurrentBtProfile, handleDeleteBtProfile } = useBtProfileHandlers(loadBtProfiles, showToast);

  return {
    effectiveFeatureStatuses, audioSinks, btProfiles, loadBtProfiles, handleSaveCurrentBtProfile, handleDeleteBtProfile,
    officialClientStatus, localSettings, setLocalSettings,
    deprecationWarnings, isDevMode, liveResilienceStatus, setLiveResilienceStatus, liveMprisStatus,
    liveEcoStatus, liveGameOverride, showResetStatsModal, setShowResetStatsModal, resettingStats, setResettingStats, steamMenuPos, setSteamMenuPos, loadAudioSinks, checkOfficialClient, eq,
    handleToggleFeature, updateSetting, handlePhase21Setting,
  };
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
