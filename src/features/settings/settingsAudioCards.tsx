import { useState, useCallback, useRef } from "react";
import { DropdownItem, Focusable, SliderField } from "@decky/ui";
import { rpcClient } from "../../core/rpcClient";
import { nowMs } from "../../core/time";
import { FaSlidersH, FaBluetooth } from "react-icons/fa";
import { ActiveGameOverrideInfo, AudioBackend, AudioSinkInfo, BluetoothAudioProfile, EqualizerPreset, StatusResponse } from "../../contracts/types";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton, InteractiveRow } from "../../shared/components/InteractiveRow";
import { EQ_PRESET_CURVES, normalizeEqBands, renderEqBandFaders } from "../../shared/components/EqBandFaders";
import { EQ_PRESET_LABELS } from "../soundtracks/soundtrackUtils";
import { EQ_PRESET_ROWS, getSettingMeta } from "./settingsCardHelpers";

import { CrossfadeSettingRow, renderMetaSlider } from "./settingsPlaybackCards";
import { SettingsMap, readBoolSetting, readNumSetting, readStrSetting, renderToggleRowBadge } from "./settingsSystemCards";

function applyEqSync({
  settings,
  eqDirtyUntilRef,
  lastSyncedEqRef,
  localBandsRef,
  preampModeRef,
  preampDbRef,
  setLocalEqPreset,
  setLocalCustomBands,
  setPreampMode,
  setPreampDb,
  setLocalBands,
}: {
  settings: SettingsMap;
  eqDirtyUntilRef: React.MutableRefObject<number>;
  lastSyncedEqRef: React.MutableRefObject<string>;
  localBandsRef: React.MutableRefObject<number[]>;
  preampModeRef: React.MutableRefObject<"auto" | "manual">;
  preampDbRef: React.MutableRefObject<number>;
  setLocalEqPreset: (p: EqualizerPreset) => void;
  setLocalCustomBands: (b: number[]) => void;
  setPreampMode: (m: "auto" | "manual") => void;
  setPreampDb: (d: number) => void;
  setLocalBands: (b: number[]) => void;
}) {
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
    applyEqSync({
      settings, eqDirtyUntilRef, lastSyncedEqRef, localBandsRef, preampModeRef, preampDbRef,
      setLocalEqPreset, setLocalCustomBands, setPreampMode, setPreampDb, setLocalBands,
    });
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

  const { handlePreampModeChange, handlePreampDbChange } = useEqPreampHandlers({
    eqDirtyUntilRef,
    preampModeRef,
    preampDbRef,
    setPreampMode,
    setPreampDb,
    refreshStatus,
    showToast,
  });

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

function useEqPreampHandlers({
  eqDirtyUntilRef,
  preampModeRef,
  preampDbRef,
  setPreampMode,
  setPreampDb,
  refreshStatus,
  showToast,
}: {
  eqDirtyUntilRef: React.MutableRefObject<number>;
  preampModeRef: React.MutableRefObject<"auto" | "manual">;
  preampDbRef: React.MutableRefObject<number>;
  setPreampMode: (m: "auto" | "manual") => void;
  setPreampDb: (db: number) => void;
  refreshStatus: () => void;
  showToast: (msg: string) => void;
}) {
  const handlePreampModeChange = useCallback(async (mode: "auto" | "manual") => {
    eqDirtyUntilRef.current = nowMs() + 2500;
    preampModeRef.current = mode;
    setPreampMode(mode);
    const res = await rpcClient.setEqPreamp(mode, preampDbRef.current);
    if (res && res.ok === false) showToast("Equalizer engine unavailable — preamp not saved");
    else refreshStatus();
  }, [eqDirtyUntilRef, preampDbRef, preampModeRef, refreshStatus, setPreampMode, showToast]);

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
  }, [eqDirtyUntilRef, preampDbRef, preampModeRef, refreshStatus, setPreampDb, setPreampMode, showToast]);

  return { handlePreampModeChange, handlePreampDbChange };
}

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

function renderEqPreampSection({
  preampMode,
  effectivePreampDb,
  peakHeadroomDb,
  hasClipRisk,
  onPreampModeChange,
  onPreampDbChange,
  tr,
}: {
  preampMode: "auto" | "manual";
  effectivePreampDb: number;
  peakHeadroomDb: number;
  hasClipRisk: boolean;
  onPreampModeChange?: (mode: "auto" | "manual") => void;
  onPreampDbChange?: (db: number) => void;
  tr: (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string, params?: Record<string, string | number>) => string;
}) {
  return (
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
      {renderEqPreampSection({
        preampMode,
        effectivePreampDb,
        peakHeadroomDb,
        hasClipRisk,
        onPreampModeChange,
        onPreampDbChange,
        tr,
      })}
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

function renderBluetoothProfileRow({
  profile,
  onCalibrateProfile,
  onDelete,
  tr,
}: {
  profile: BluetoothAudioProfile;
  onCalibrateProfile: (profile: BluetoothAudioProfile) => void;
  onDelete: (prefix: string) => Promise<void> | void;
  tr: (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string, params?: Record<string, string | number>) => string;
}) {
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
        <DeckifyPillButton
          data-testid={`bt-profile-calibrate-${profile.prefix}`}
          onClick={() => onCalibrateProfile(profile)}
          style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "4px 10px", fontSize: 12, fontWeight: 700 }}
        >
          {tr("audioDsp.btProfilesCalibrateLatency", "Calibrate Latency")}
        </DeckifyPillButton>
        <DeckifyPillButton
          data-testid={`bt-profile-delete-${profile.prefix}`}
          onClick={() => void onDelete(profile.prefix)}
          style={{ width: "auto", minWidth: "auto", minHeight: 34, padding: "4px 10px", fontSize: 12, fontWeight: 700 }}
        >
          {tr("audioDsp.btProfilesDelete", "Delete")}
        </DeckifyPillButton>
      </Focusable>
    </div>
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
        <DeckifyPillButton
          data-testid="bt-profile-save-current"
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
        </DeckifyPillButton>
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
          {profiles.map((profile) =>
            renderBluetoothProfileRow({ profile, onCalibrateProfile, onDelete, tr }),
          )}
        </Focusable>
      )}
    </div>
  );
}

function renderCutsceneControls({
  cutsceneAction,
  cutsceneThresholdDb,
  cutsceneHoldMs,
  cutsceneResumeMs,
  cutsceneDuckPct,
  updateSetting,
  tr,
}: {
  cutsceneAction: string;
  cutsceneThresholdDb: number;
  cutsceneHoldMs: number;
  cutsceneResumeMs: number;
  cutsceneDuckPct: number;
  updateSetting: (key: string, value: unknown) => Promise<void>;
  tr: (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string) => string;
}) {
  return (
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
  );
}

function renderOverlayAutoMuteOptions(
  autoMuteAction: string,
  updateSetting: (key: string, value: unknown) => Promise<void>,
  tr: (key: Parameters<ReturnType<typeof useTranslation>["t"]>[0], fallback: string) => string,
) {
  return (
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
      {autoMuteOverlay && renderOverlayAutoMuteOptions(autoMuteAction, updateSetting, tr)}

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
      {cutsceneEnabled && renderCutsceneControls({
        cutsceneAction,
        cutsceneThresholdDb,
        cutsceneHoldMs,
        cutsceneResumeMs,
        cutsceneDuckPct,
        updateSetting,
        tr,
      })}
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
