import { FC, useCallback, useEffect, useState } from "react";
import { DropdownItem, Focusable, TextField, ToggleField } from "@decky/ui";
import type { ChordBindingsMap, StatusResponse } from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import { rpcClient } from "../../core/rpcClient";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import type { SettingsEntry } from "./settingsRegistry";
import {
  COMPACT_BTN_STYLE,
  renderControllerNavCard,
  renderNotificationsChordsCard,
  useSettingsTabController,
} from "./settingsCards";

const VOICE_MODELS = [
  { id: "tiny" as const, labelKey: "voiceSearch.modelTiny" as const },
  { id: "base" as const, labelKey: "voiceSearch.modelBase" as const },
  { id: "small" as const, labelKey: "voiceSearch.modelSmall" as const },
];

const VOICE_LANGUAGES = [
  { data: "auto", labelKey: "voiceSearch.languageAuto" as const },
  { data: "en", label: "English" },
  { data: "nl", label: "Nederlands" },
  { data: "de", label: "Deutsch" },
  { data: "es", label: "Español" },
  { data: "fr", label: "Français" },
  { data: "ja", label: "日本語" },
  { data: "ko", label: "한국어" },
  { data: "pt-BR", label: "Português (BR)" },
  { data: "zh-CN", label: "简体中文" },
] as const;

interface VoiceSourceItem {
  name?: string;
  description?: string;
  is_default?: boolean;
}

function useVoiceSearchCardState(
  selectedModel: "tiny" | "base" | "small",
  t: ReturnType<typeof useTranslation>["t"],
  showToast: (msg: string) => void,
) {
  const [engineLabel, setEngineLabel] = useState<string | null>(null);
  const [engineAvailable, setEngineAvailable] = useState<boolean>(false);
  const [modelInstalled, setModelInstalled] = useState<boolean>(false);
  const [sources, setSources] = useState<VoiceSourceItem[]>([]);
  const [busyModel, setBusyModel] = useState<boolean>(false);

  const loadVoiceStatus = useCallback(async () => {
    try {
      const statusRes = await rpcClient.getVoiceSearchStatus?.();
      if (statusRes && typeof statusRes === "object") {
        const eng = typeof statusRes.engine === "string" && statusRes.engine ? statusRes.engine : null;
        setEngineLabel(eng);
        setEngineAvailable(Boolean(eng));
        setModelInstalled(Boolean(statusRes.model_installed));
      }
    } catch {
      setEngineLabel(null);
      setEngineAvailable(false);
    }
    try {
      const srcRes = await rpcClient.listVoiceSources?.();
      setSources(srcRes && Array.isArray(srcRes.sources) ? (srcRes.sources as VoiceSourceItem[]) : []);
    } catch {
      setSources([]);
    }
  }, []);

  useEffect(() => { void loadVoiceStatus(); }, [loadVoiceStatus]);

  const handleModelAction = useCallback(async (action: "download" | "delete") => {
    setBusyModel(true);
    try {
      const res = action === "download"
        ? await rpcClient.downloadVoiceModel?.(selectedModel)
        : await rpcClient.deleteVoiceModel?.(selectedModel);
      if (res && res.ok === false) {
        /* v8 ignore start -- fallback toast when backend error is non-string */
        showToast(typeof res.error === "string" ? res.error : t("voiceSearch.unavailableHint"));
        /* v8 ignore stop -- end fallback toast when backend error is non-string */
      } else {
        setModelInstalled(action === "download");
        void loadVoiceStatus();
      }
    } catch {
      showToast(t("voiceSearch.unavailableHint"));
    } finally {
      setBusyModel(false);
    }
  }, [loadVoiceStatus, selectedModel, showToast, t]);

  return { engineLabel, engineAvailable, modelInstalled, sources, busyModel, handleModelAction };
}

function renderVoiceModelSelector({
  selectedModel,
  modelInstalled,
  busyModel,
  onSelectModel,
  onModelAction,
  t,
}: {
  selectedModel: "tiny" | "base" | "small";
  modelInstalled: boolean;
  busyModel: boolean;
  onSelectModel: (id: "tiny" | "base" | "small") => void;
  onModelAction: (action: "download" | "delete") => void;
  t: ReturnType<typeof useTranslation>["t"];
}) {
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
      <span style={{ fontSize: 12, fontWeight: 600 }}>{t("voiceSearch.modelLabel")}</span>
      <Focusable flow-children="horizontal" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
        {VOICE_MODELS.map((m) => {
          const active = selectedModel === m.id;
          return (
            <DeckifyPillButton
              key={m.id}
              data-testid={`voice-model-pill-${m.id}`}
              active={active}
              onClick={() => onSelectModel(m.id)}
              style={{
                ...COMPACT_BTN_STYLE,
                border: active ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.12)",
                background: active ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.18)" : "rgba(255,255,255,0.06)",
              }}
            >
              {t(m.labelKey)}
            </DeckifyPillButton>
          );
        })}
      </Focusable>
      {selectedModel === "small" && (
        <div data-testid="voice-model-small-warning" style={{ fontSize: 11, color: "#FFD54F", fontWeight: 600 }}>
          {t("voiceSearch.modelSmallWarning")}
        </div>
      )}
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <DeckifyPillButton data-testid="voice-model-download-btn" disabled={busyModel} onClick={() => onModelAction("download")} style={COMPACT_BTN_STYLE}>
          {modelInstalled ? t("voiceSearch.modelInstalled") : t("voiceSearch.modelDownload")}
        </DeckifyPillButton>
        <DeckifyPillButton data-testid="voice-model-delete-btn" disabled={busyModel} onClick={() => onModelAction("delete")} style={{ ...COMPACT_BTN_STYLE, background: "rgba(255, 85, 85, 0.2)", color: "#FF5555", border: "1px solid rgba(255, 85, 85, 0.5)" }}>
          {t("voiceSearch.modelDelete")}
        </DeckifyPillButton>
      </Focusable>
    </div>
  );
}

const VoiceSearchSettingsCard: FC<{
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  showToast: (msg: string) => void;
}> = ({ c, t, showToast }) => {
  const ls = c.localSettings;
  const enabled = Boolean(ls.voice_search_enabled ?? false);
  const selectedModel = (ls.voice_search_model as "tiny" | "base" | "small" | undefined) ?? "base";
  const selectedLanguage = String(ls.voice_search_language ?? "auto");
  const selectedMic = String(ls.voice_search_mic_source ?? "");
  const [binaryPath, setBinaryPath] = useState<string>(String(ls.voice_search_binary_path ?? ""));
  const { engineLabel, engineAvailable, modelInstalled, sources, busyModel, handleModelAction } =
    useVoiceSearchCardState(selectedModel, t, showToast);

  const micOptions = [
    { data: "", label: t("voiceSearch.micDefault") },
    ...sources.filter((s) => typeof s.name === "string" && s.name.length > 0).map((s) => ({ data: String(s.name), label: s.description || String(s.name) })),
  ];
  const langOptions = VOICE_LANGUAGES.map((opt) => ({ data: opt.data, label: "labelKey" in opt ? t(opt.labelKey) : opt.label }));

  return (
    <div data-testid="voice-search-settings-card" style={{ marginBottom: 20, padding: 14, borderRadius: 10, background: "var(--deckify-surface, rgba(255,255,255,0.04))", display: "flex", flexDirection: "column", gap: 10 }}>
      <div>
        <h3 style={{ fontSize: 14, fontWeight: 700, color: "var(--deckify-accent, #1DB954)", margin: "0 0 4px 0" }}>{t("voiceSearch.title")}</h3>
        <p style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", margin: 0 }}>{t("voiceSearch.description")}</p>
      </div>
      <ToggleField label={t("voiceSearch.enableLabel")} description={t("voiceSearch.enableDesc")} checked={enabled} onChange={(val) => { void c.updateSetting("voice_search_enabled", val); }} />
      <div data-testid="voice-search-engine-status" style={{ fontSize: 12, color: engineAvailable ? "var(--deckify-accent, #1DB954)" : "#FFD54F" }}>
        <strong>{t("voiceSearch.engineStatus")}:</strong>{" "}
        {engineAvailable && engineLabel ? t("voiceSearch.engineAvailable", { engine: engineLabel }) : t("voiceSearch.engineMissing")}
      </div>
      <div style={{ fontSize: 11, color: "var(--deckify-text-muted, #B8BCBF)" }}>{t("voiceSearch.setupHint")}</div>
      <div>
        <TextField label={t("voiceSearch.customBinaryLabel")} description={t("voiceSearch.customBinaryPlaceholder")} value={binaryPath} onChange={(e) => { const nextVal = e.target.value; setBinaryPath(nextVal); void c.updateSetting("voice_search_binary_path", nextVal); }} />
      </div>
      {renderVoiceModelSelector({
        selectedModel,
        modelInstalled,
        busyModel,
        onSelectModel: (id) => { void c.updateSetting("voice_search_model", id); },
        onModelAction: (action) => void handleModelAction(action),
        t,
      })}
      <DropdownItem label={t("voiceSearch.languageLabel")} rgOptions={langOptions} selectedOption={selectedLanguage} onChange={(opt) => { void c.updateSetting("voice_search_language", opt.data); }} />
      <DropdownItem label={t("voiceSearch.micLabel")} rgOptions={micOptions} selectedOption={selectedMic} onChange={(opt) => { void c.updateSetting("voice_search_mic_source", opt.data); }} />
      <div data-testid="voice-search-privacy-note"
        style={{ fontSize: 11, color: "var(--deckify-text-muted, #B8BCBF)", lineHeight: 1.4 }}
      >
        {t("voiceSearch.privacyNote")}
      </div>
    </div>
  );
};

export interface ControlsChordsCategoryProps {
  status: StatusResponse | null;
  c: ReturnType<typeof useSettingsTabController>;
  t: ReturnType<typeof useTranslation>["t"];
  currentChordBindings: ChordBindingsMap;
  handleSaveChordBindings: (next: ChordBindingsMap) => Promise<boolean>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
}

export function buildControlsChordsEntries({
  status,
  c,
  t,
  currentChordBindings,
  handleSaveChordBindings,
  showToast,
  refreshStatus,
}: ControlsChordsCategoryProps): SettingsEntry[] {
  const ls = c.localSettings;
  return [
    {
      id: "controls-chords",
      categoryId: "controls_chords",
      title: "Notifications & Chords",
      keywords: "chord shortcut button binding notifications toast gamepad steam qam",
      node: renderNotificationsChordsCard({
        status,
        localSettings: ls,
        chordsActive: isFeatureActive(c.effectiveFeatureStatuses, "input_chords"),
        currentChordBindings,
        handleSaveChordBindings,
        updateSetting: c.updateSetting,
        showToast,
        refreshStatus,
        t,
      }),
    },
    {
      id: "controls-controller-nav",
      categoryId: "controls_chords",
      title: "Controller Navigation",
      keywords: "controller d-pad trigger l2 r2 page size seek seconds navigation",
      node: renderControllerNavCard({
        status,
        localSettings: ls,
        updateSetting: c.updateSetting,
        showToast,
      }),
    },
    {
      id: "controls-voice-search",
      categoryId: "controls_chords",
      title: t("voiceSearch.title"),
      keywords: "voice microphone whisper stt speech spraak",
      node: <VoiceSearchSettingsCard c={c} t={t} showToast={showToast} />,
    },
  ];
}

export const ControlsChordsCategory: FC<ControlsChordsCategoryProps> = (props) => (
  <>
    {buildControlsChordsEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
