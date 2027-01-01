import { FC } from "react";
import { Focusable, SliderField, ToggleField } from "@decky/ui";
import { useTranslation } from "../../i18n";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { CARD_STYLE } from "./StorageDashboardCard";
import type {
  AccentThemeMode,
  EcoStatusInfo,
  StatusResponse,
  TvAutoActivateMode,
  TvVisualizerStyle,
} from "../../contracts/types";
import { isFeatureActive } from "../../contracts/types";
import type { SettingsEntry } from "./settingsRegistry";
import {
  SettingsMap,
  TvSettingsCard,
  firstDefined,
  readBoolSetting,
  readNumSetting,
  readStrSetting,
  renderAccentThemeCard,
  EcoModeCard,
  renderOverlayHudSettingsCard,
  useSettingsTabController,
} from "./settingsCards";

export interface AppearanceHudCategoryProps {
  status: StatusResponse | null;
  ecoStatus?: EcoStatusInfo | null;
  c: ReturnType<typeof useSettingsTabController>;
  showToast: (msg: string) => void;
  refreshStatus: () => void;
  onSelectAccentTheme: (mode: AccentThemeMode) => void;
  onPhase21: (key: string, val: unknown) => void;
}

function buildAppearanceHudExtraEntries({
  status,
  c,
  onPhase21,
}: Pick<AppearanceHudCategoryProps, "status" | "c" | "onPhase21">): SettingsEntry[] {
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  return [
    {
      id: "appearance-tv-mini-hud",
      categoryId: "appearance_hud",
      title: "TV Corner Mini-HUD",
      keywords: "tv mini hud corner 10-foot always visible docked auto",
      node: (
        <TvMiniHudCard
          mode={readStrSetting(ls, rs, "tv_mini_hud_mode", "auto") as "auto" | "on" | "off"}
          alwaysVisible={readBoolSetting(ls, rs, "tv_mini_hud_always_visible", false)}
          onUpdateSetting={onPhase21}
        />
      ),
    },
    {
      id: "appearance-spotify-canvas",
      categoryId: "appearance_hud",
      title: "Spotify Canvas",
      keywords: "canvas video looping artwork overlay eco fallback opt-in",
      node: (
        <SpotifyCanvasCard
          canvasEnabled={readBoolSetting(ls, rs, "canvas_enabled", false)}
          canvasOverlayEnabled={readBoolSetting(ls, rs, "canvas_overlay_enabled", false)}
          onUpdateSetting={onPhase21}
        />
      ),
    },
    {
      id: "appearance-audio-features-lyrics",
      categoryId: "appearance_hud",
      title: "Audio Features & Lyrics",
      keywords: "bpm energy key camelot reccobeats fallback privacy lyrics translation tlyric karaoke netease",
      node: (
        <AudioFeaturesLyricsCard
          badgesEnabled={readBoolSetting(ls, rs, "audio_features_badges_enabled", true)}
          keyFormat={readStrSetting(ls, rs, "audio_features_key_format", "standard") === "camelot" ? "camelot" : "standard"}
          externalFallback={readBoolSetting(ls, rs, "audio_features_external_fallback", false)}
          karaokeDefault={readBoolSetting(ls, rs, "lyrics_karaoke_enabled", true)}
          translationDefault={readBoolSetting(ls, rs, "lyrics_translation_enabled", false)}
          translationScale={readNumSetting(ls, rs, "lyrics_translation_scale", 1.0)}
          overlayTranslation={readBoolSetting(ls, rs, "overlay_lyrics_translation_enabled", false)}
          neteaseEnrichment={readBoolSetting(ls, rs, "netease_enrichment_enabled", false)}
          onUpdateSetting={onPhase21}
        />
      ),
    },
  ];
}

export function buildAppearanceHudEntries({
  status,
  ecoStatus,
  c,
  showToast,
  refreshStatus,
  onSelectAccentTheme,
  onPhase21,
}: AppearanceHudCategoryProps): SettingsEntry[] {
  const rs = status?.settings as SettingsMap | undefined;
  const ls = c.localSettings;
  const effectiveEcoStatus = firstDefined([ecoStatus, c.liveEcoStatus, status?.eco_status], null);

  const entries: SettingsEntry[] = [
    {
      id: "appearance-accent-theme",
      categoryId: "appearance_hud",
      title: "Accent Theme",
      keywords: "theme accent color spotify green dynamic album glow steamos blue appearance",
      node: renderAccentThemeCard(readStrSetting(ls, rs, "accent_theme", "spotify_green") as AccentThemeMode, onSelectAccentTheme),
    },
  ];

  if (isFeatureActive(c.effectiveFeatureStatuses, "eco")) {
    entries.push({
      id: "appearance-eco-mode",
      categoryId: "appearance_hud",
      title: "Eco Mode & Power Saving",
      keywords: "eco power battery oled suspend animation timeout sleep",
      node: (
        <EcoModeCard
          ecoStatus={effectiveEcoStatus}
          ecoEnabled={readBoolSetting(ls, rs, "eco_mode_enabled", true)}
          timeoutMinutes={readNumSetting(ls, rs, "eco_timeout_minutes", 15)}
          sleepSpotifyClient={readBoolSetting(ls, rs, "eco_sleep_spotify_client", false)}
          onUpdateSetting={onPhase21}
        />
      ),
    });
  }

  entries.push(
    {
      id: "appearance-tv-settings",
      categoryId: "appearance_hud",
      title: "TV Split-View & Visualizer",
      keywords: "tv docked split view visualizer burn in guard bars hotplug",
      node: (
        <TvSettingsCard
          autoActivateMode={readStrSetting(ls, rs, "tv_auto_activate_mode", "off") as TvAutoActivateMode}
          visualizerEnabled={readBoolSetting(ls, rs, "tv_visualizer_enabled", true)}
          visualizerStyle={readStrSetting(ls, rs, "tv_visualizer_style", "left_bars") as TvVisualizerStyle}
          burnInGuardEnabled={readBoolSetting(ls, rs, "tv_burnin_guard_enabled", false)}
          tvConnected={Boolean(status?.tv_context?.is_tv_connected)}
          hardwareLabel={status?.tv_context?.hardware_label}
          onUpdateSetting={onPhase21}
        />
      ),
    },
    {
      id: "appearance-overlay-hud",
      categoryId: "appearance_hud",
      title: "Overlay HUD",
      keywords: "overlay hud position opacity duration in-game toast corner lyrics",
      node: renderOverlayHudSettingsCard({ status, localSettings: ls, updateSetting: c.updateSetting, showToast, refreshStatus }),
    },
    ...buildAppearanceHudExtraEntries({ status, c, onPhase21 }),
  );

  return entries;
}

const TvMiniHudCard: FC<{
  mode: "auto" | "on" | "off";
  alwaysVisible: boolean;
  onUpdateSetting: (key: string, val: unknown) => void;
}> = ({ mode, alwaysVisible, onUpdateSetting }) => {
  const { t } = useTranslation();
  const modes: Array<{ id: "auto" | "on" | "off"; label: string }> = [
    { id: "auto", label: t("tvMiniHud.modeAuto") },
    { id: "on", label: t("tvMiniHud.modeOn") },
    { id: "off", label: t("tvMiniHud.modeOff") },
  ];
  return (
    <div data-testid="settings-tv-mini-hud-card" style={CARD_STYLE}>
      <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 12px 0", color: "var(--deckify-accent, #1DB954)" }}>
        {t("tvMiniHud.title")}
      </h3>
      <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 6 }}>
        {t("tvMiniHud.modeLabel")}
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 12 }}>
        {modes.map((opt) => {
          const active = mode === opt.id;
          return (
            <DeckifyPillButton
              key={opt.id}
              data-testid={`settings-tv-mini-hud-mode-${opt.id}`}
              onClick={() => onUpdateSetting("tv_mini_hud_mode", opt.id)}
              style={{
                minHeight: 36,
                width: "auto",
                padding: "6px 14px",
                fontSize: 12,
                fontWeight: 600,
                border: active ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.12)",
                background: active
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
                  : "var(--deckify-surface, rgba(255,255,255,0.06))",
                color: active ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
              }}
            >
              {opt.label}
            </DeckifyPillButton>
          );
        })}
      </Focusable>
      <ToggleField
        label={t("tvMiniHud.alwaysVisible")}
        checked={alwaysVisible}
        onChange={(val) => onUpdateSetting("tv_mini_hud_always_visible", val)}
      />
    </div>
  );
};

const SpotifyCanvasCard: FC<{
  canvasEnabled: boolean;
  canvasOverlayEnabled: boolean;
  onUpdateSetting: (key: string, val: unknown) => void;
}> = ({ canvasEnabled, canvasOverlayEnabled, onUpdateSetting }) => {
  const { t } = useTranslation();
  return (
    <div data-testid="settings-canvas-card" style={CARD_STYLE}>
      <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 12px 0", color: "var(--deckify-accent, #1DB954)" }}>
        {t("canvas.title")}
      </h3>
      <ToggleField
        label={t("canvas.enableLabel")}
        description={t("canvas.enableDesc")}
        checked={canvasEnabled}
        onChange={(val) => onUpdateSetting("canvas_enabled", val)}
      />
      <ToggleField
        label={t("canvas.overlayLabel")}
        description={t("canvas.overlayDesc")}
        disabled={!canvasEnabled}
        checked={canvasEnabled && canvasOverlayEnabled}
        onChange={(val) => onUpdateSetting("canvas_overlay_enabled", val)}
      />
      <div style={{ fontSize: 11, color: "var(--deckify-text-muted, #B8BCBF)", marginTop: 6 }}>
        {t("canvas.ecoFallbackHint")}
      </div>
    </div>
  );
};

const LyricsToggleGroup: FC<{
  karaokeDefault: boolean;
  translationDefault: boolean;
  translationScale: number;
  overlayTranslation: boolean;
  neteaseEnrichment: boolean;
  translationLabel: string;
  onUpdateSetting: (key: string, val: unknown) => void;
}> = ({
  karaokeDefault,
  translationDefault,
  translationScale,
  overlayTranslation,
  neteaseEnrichment,
  translationLabel,
  onUpdateSetting,
}) => (
  <>
    <ToggleField
      label="Enable Karaoke Word Sync by Default"
      checked={karaokeDefault}
      onChange={(val) => onUpdateSetting("lyrics_karaoke_enabled", val)}
    />
    <ToggleField
      label={translationLabel}
      checked={translationDefault}
      onChange={(val) => onUpdateSetting("lyrics_translation_enabled", val)}
    />
    <SliderField
      label="Translation Font Size"
      description="Scale translated lyrics for handheld or 10-foot TV reading."
      value={Math.max(0.75, Math.min(1.4, Number.isFinite(translationScale) ? translationScale : 1.0))}
      min={0.75}
      max={1.4}
      step={0.05}
      showValue
      valueSuffix="x"
      onChange={(val) => onUpdateSetting("lyrics_translation_scale", Math.round(val * 20) / 20)}
    />
    <ToggleField
      label="Show Translated Lyrics in Overlay HUD"
      checked={overlayTranslation}
      onChange={(val) => onUpdateSetting("overlay_lyrics_translation_enabled", val)}
    />
    <ToggleField
      label="Enable NetEase Lyrics Enrichment (Karaoke & Translation)"
      description="Opt-in fallback when LRCLIB lacks word-level or translated lyrics (±5s duration match, bypassed in Travel Mode)."
      checked={neteaseEnrichment}
      onChange={(val) => onUpdateSetting("netease_enrichment_enabled", val)}
    />
  </>
);

const AudioFeaturesLyricsCard: FC<{
  badgesEnabled: boolean;
  keyFormat: "standard" | "camelot";
  externalFallback: boolean;
  karaokeDefault: boolean;
  translationDefault: boolean;
  translationScale: number;
  overlayTranslation: boolean;
  neteaseEnrichment: boolean;
  onUpdateSetting: (key: string, val: unknown) => void;
}> = ({
  badgesEnabled,
  keyFormat,
  externalFallback,
  karaokeDefault,
  translationDefault,
  translationScale,
  overlayTranslation,
  neteaseEnrichment,
  onUpdateSetting,
}) => {
  const { t } = useTranslation();
  return (
  <div data-testid="audio-features-lyrics-card" style={CARD_STYLE}>
    <h3 style={{ fontSize: 16, fontWeight: 600, margin: "0 0 12px 0", color: "var(--deckify-accent, #1DB954)" }}>
      {t("audioFeatures.settingsCardTitle")}
    </h3>
    <ToggleField
      label={t("audioFeatures.showBadgesLabel")}
      checked={badgesEnabled}
      onChange={(val) => onUpdateSetting("audio_features_badges_enabled", val)}
    />
    <div style={{ margin: "8px 0 12px 0", opacity: badgesEnabled ? 1 : 0.5 }}>
      <div style={{ fontSize: 12, color: "var(--deckify-text-muted, #B8BCBF)", marginBottom: 6 }}>
        {t("audioFeatures.keyFormatLabel")}
      </div>
      <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {(["standard", "camelot"] as const).map((fmt) => {
          const active = keyFormat === fmt;
          const labelKey = fmt === "standard" ? "audioFeatures.keyFormatStandard" : "audioFeatures.keyFormatCamelot";
          return (
            <DeckifyPillButton
              key={fmt}
              data-testid={`settings-key-format-${fmt}`}
              disabled={!badgesEnabled}
              onClick={() => onUpdateSetting("audio_features_key_format", fmt)}
              style={{
                minHeight: 36,
                width: "auto",
                padding: "6px 14px",
                fontSize: 12,
                fontWeight: 600,
                border: active ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.12)",
                background: active
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
                  : "var(--deckify-surface, rgba(255,255,255,0.06))",
                color: active ? "var(--deckify-accent, #1DB954)" : "var(--deckify-text, #FFFFFF)",
              }}
            >
              {t(labelKey)}
            </DeckifyPillButton>
          );
        })}
      </Focusable>
    </div>
    <ToggleField
      label={t("audioFeatures.externalFallbackLabel")}
      description={t("audioFeatures.externalFallbackHint")}
      checked={externalFallback}
      onChange={(val) => onUpdateSetting("audio_features_external_fallback", val)}
    />
    <LyricsToggleGroup
      karaokeDefault={karaokeDefault}
      translationDefault={translationDefault}
      translationScale={translationScale}
      overlayTranslation={overlayTranslation}
      neteaseEnrichment={neteaseEnrichment}
      translationLabel={t("lyrics.translationDefaultLabel")}
      onUpdateSetting={onUpdateSetting}
    />
  </div>
  );
};

export const AppearanceHudCategory: FC<AppearanceHudCategoryProps> = (props) => (
  <>
    {buildAppearanceHudEntries(props).map((entry) => (
      <div key={entry.id}>{entry.node}</div>
    ))}
  </>
);
