import { useEffect, useState, useCallback, useRef, FC, ReactNode, CSSProperties } from "react";
import {
  PanelSection,
  PanelSectionRow,
  ToggleField,
  Field,
  DropdownItem,
  ButtonItem,
  SliderField,
  Focusable,
  DialogButton,
  Router,
} from "@decky/ui";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import {
  FaMusic,
  FaPlay,
  FaPause,
  FaStepBackward,
  FaStepForward,
  FaRandom,
  FaRedo,
  FaHeart,
  FaRegHeart,
  FaPlus,
  FaCompactDisc,
  FaChevronDown,
  FaChevronRight,
  FaMicrophone,
  FaMicrophoneSlash,
  FaMoon,
  FaStop,
} from "react-icons/fa";
import { QRCodeSVG } from "qrcode.react";
import { usePlaybackClock } from "../../shared/hooks/usePlaybackClock";
import { formatMs, focusHalo } from "../../shared/components/InteractiveRow";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { PlaybackStatusPill, isDegradedFsmState } from "../../shared/components/PlaybackStatusPill";
import { shouldAcceptSeq } from "../../shared/hooks/usePlaybackStatus";
import { createStepAccumulator, createTrailingCoalescer } from "../../core/coalesce";
import { isSpokenContent, getNextCycleSpeed, formatPlaybackSpeed } from "../../shared/utils/playback";
import { getThemeCssVars, registerThemeDocument, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { useTranslation } from "../../i18n";
import { rpcClient } from "../../core/rpcClient";
import { SETTINGS_META } from "../../contracts/settingsMeta";
import {
  activeGameListeners,
  applyThemeBusSync,
  backendBindCurrentMusicToGame,
  backendClearOfflineOutbox,
  backendConfirmPendingClientId,
  backendControlPlayback,
  backendGetAuthStatus,
  backendGetDevices,
  backendGetDuckingState,
  backendGetOfflineOutboxState,
  backendGetPendingClientId,
  backendGetStatus,
  backendQuickPlayPinned,
  backendRejectPendingClientId,
  backendRestoreBookmark,
  backendSeekPlayback,
  backendSetPlaybackSpeed,
  backendSetRepeat,
  backendSetSetting,
  backendSetShuffle,
  backendSetTravelMode,
  backendSetVolume,
  backendStart,
  backendStartOAuth,
  backendStop,
  backendToggleLike,
  backendTransferPlayback,
  backendReplayOfflineMutations,
  openExpandedView,
  runtimeState,
} from "../../core/pluginRuntime";
import {
  isFeatureActive,
  type AudioStreamInfo,
  type EcoStatusInfo,
  type EngineSettings,
  type FeatureStatus,
  type FsmState,
  type PinnedPlaylistItem,
  type ResilienceStatusInfo,
  type SpotifyDevice,
  type StatusResponse,
  type TrackMeta,
  type TvLayoutOverride,
} from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";

type ButtonClickEvent = { currentTarget?: EventTarget | { blur?: () => void } | null } | undefined;

function gamepadFocusProps(
  key: string,
  focusedKey: string | null,
  setFocusedKey: React.Dispatch<React.SetStateAction<string | null>>,
  baseStyle: CSSProperties,
) {
  return {
    onGamepadFocus: () => setFocusedKey(key),
    onGamepadBlur: () => setFocusedKey((k) => (k === key ? null : k)),
    style: { ...baseStyle, ...focusHalo(focusedKey === key) },
  };
}

import {
  type DockAudioPayload,
  type DuckingPayload,
  type LibrespotEventPayload,
  type OutboxCountsPayload,
  type PlaybackSpeedPayload,
  type SessionRestoredPayload,
  type SoundtrackPromptPayload,
  type TravelModePayload,
  applyStatusSnapshot,
  findLocalDeckDevice,
  getErrorMessage,
} from "./qamSnapshotHelpers";



interface PinnedPillProps {
  pill: PinnedPlaylistItem;
  isActive: boolean;
  fallbackIcon: ReactNode;
  onClick: () => void;
}

const QAM_CARD_STYLE: CSSProperties = {
  padding: "8px 10px",
  borderRadius: 10,
  background: "rgba(255, 255, 255, 0.05)",
  border: "1px solid rgba(255, 255, 255, 0.10)",
};

/**
 * Validates OAuth QR landing URLs (APP-27, T-49-21).
 * Permits https:// URLs and loopback http://127.0.0.1 / http://localhost URLs only.
 * Rejects javascript:, data:, file:, embedded credentials, control chars, and backslashes.
 */
export function isSafeQrLandingUrl(raw: unknown): boolean {
  if (typeof raw !== "string" || raw.length === 0) return false;
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(raw)) return false;
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return false;
  }
  if (parsed.username || parsed.password) return false;
  if (parsed.protocol === "https:") return true;
  if (
    parsed.protocol === "http:" &&
    (parsed.hostname === "127.0.0.1" || parsed.hostname === "localhost")
  ) {
    return true;
  }
  return false;
}

const PinnedPill: FC<PinnedPillProps> = ({ pill, isActive, fallbackIcon, onClick }) => {
  const [focused, setFocused] = useState(false);
  const lastTriggerRef = useRef(0);
  const handleTrigger = () => {
    const now = Date.now();
    if (now - lastTriggerRef.current < 80) return;
    lastTriggerRef.current = now;
    onClick();
  };

  return (
    <Focusable
      noFocusRing
      onClick={handleTrigger}
      onActivate={handleTrigger}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      data-deckify-pinned-pill="true"
      data-focused={focused ? "true" : "false"}
      style={{
        ...focusHalo(focused),
        minHeight: 32,
        maxWidth: 132,
        minWidth: "auto",
        padding: "3px 8px",
        borderRadius: 14,
        gap: 6,
        display: "inline-flex",
        alignItems: "center",
        flexShrink: 0,
        cursor: "pointer",
        border: focused
          ? "1px solid var(--deckify-focus-ring, #fff)"
          : isActive
          ? "1px solid var(--deckify-accent, #1DB954)"
          : "1px solid rgba(255,255,255,0.12)",
        background: focused
          ? isActive
            ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.28)"
            : "rgba(255, 255, 255, 0.16)"
          : isActive
          ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
          : "rgba(255, 255, 255, 0.06)",
        color: isActive ? "var(--deckify-accent, #1DB954)" : "#fff",
        transition: "background 0.14s ease, border-color 0.14s ease",
      }}
    >
      <DeckifyImage
        src={pill.image_url}
        width={18}
        height={18}
        style={{ borderRadius: 4, flexShrink: 0 }}
        fallback={fallbackIcon}
      />
      <span
        style={{
          fontSize: 11,
          fontWeight: 700,
          lineHeight: 1.2,
          whiteSpace: "nowrap",
          overflow: "hidden",
          textOverflow: "ellipsis",
        }}
      >
        {pill.name}
      </span>
    </Focusable>
  );
};



interface QamSubscriptionHandlers {
  setIsDucked: (v: boolean) => void;
  setHasGameOverride: (v: boolean) => void;
  setEffectiveVolume: (v: number) => void;
  setActiveGameAppId: (id: number | null) => void;
  setIsPlaying: (v: boolean) => void;
  setServerPositionMs: (v: number) => void;
  setDurationMs: (v: number) => void;
  setVolume: (v: number) => void;
  setTrackMeta: (t: TrackMeta) => void;
  setIsLiked: (v: boolean) => void;
  setResilienceStatus: (r: ResilienceStatusInfo) => void;
  setEcoStatus: (e: EcoStatusInfo) => void;
  setPlaybackSpeed: (v: number) => void;
  setTravelModeEnabled: (v: boolean) => void;
  setOutboxPendingCount: (v: number) => void;
  setOutboxFailedCount: (v: number) => void;
  dockToastEnabledRef: React.RefObject<boolean | undefined>;
  resilienceToastEnabledRef: React.RefObject<boolean | undefined>;
}

function showDockAudioToast(data: DockAudioPayload | undefined, dockToastEnabled: boolean | undefined): void {
  try {
    if (!data || data.toast_enabled === false || dockToastEnabled === false) return;
    const sinkLabel = data.sink_label || data.sink || "Audio Output";
    let body = "";
    if (data.action === "docked") body = `Docked audio -> ${sinkLabel}`;
    else if (data.action === "undocked") body = `Undocked audio -> ${sinkLabel}`;
    else if (data.action === "error") {
      body = "Dock audio switch failed — kept current audio output. Check PipeWire sinks in Settings.";
    }
    if (body) toaster.toast({ title: "Deckify", body, duration: 3500 });
  } catch (err: unknown) {
    console.debug("[Deckify QAM] dock_audio_switched toast failed", err);
  }
}

function handleLibrespotEvent(ev: LibrespotEventPayload | undefined, h: QamSubscriptionHandlers): void {
  if (!ev || typeof ev !== "object") return;
  if (ev.event === "playing" || ev.event === "started") h.setIsPlaying(true);
  else if (ev.event === "paused" || ev.event === "stopped" || ev.event === "session_disconnected") {
    h.setIsPlaying(false);
  }
  if (typeof ev.position_ms === "number") h.setServerPositionMs(ev.position_ms);
  if (typeof ev.duration_ms === "number") h.setDurationMs(ev.duration_ms);
  if (typeof ev.volume === "number") h.setVolume(ev.volume);
}

function subscribePlaybackEvents(cur: () => QamSubscriptionHandlers): () => void {
  const unsubDucking = addEventListener<[DuckingPayload]>("ducking_state_changed", (data) => {
    if (!data) return;
    cur().setIsDucked(Boolean(data.is_ducked));
    cur().setHasGameOverride(Boolean(data.has_game_override));
    if (typeof data.effective_volume === "number") cur().setEffectiveVolume(data.effective_volume);
  });
  const unsubLibre = addEventListener<[LibrespotEventPayload]>("librespot_event", (ev) =>
    handleLibrespotEvent(ev, cur()),
  );
  const unsubTrackMeta = addEventListener<[TrackMeta]>("track_metadata", (meta) => {
    if (!meta || typeof meta !== "object") return;
    cur().setTrackMeta(meta);
    if (typeof meta.duration_ms === "number" && meta.duration_ms > 0) cur().setDurationMs(meta.duration_ms);
    if (typeof meta.is_liked === "boolean") cur().setIsLiked(meta.is_liked);
  });
  const unsubPlaybackSpeed = addEventListener<[PlaybackSpeedPayload]>("playback_speed_changed", (data) => {
    if (data && typeof data.speed === "number") cur().setPlaybackSpeed(data.speed);
  });
  const unsubTravelMode = addEventListener<[TravelModePayload]>("travel_mode_changed", (data) => {
    if (data && typeof data.travel_mode_enabled === "boolean") cur().setTravelModeEnabled(data.travel_mode_enabled);
  });
  return () => {
    removeEventListener("ducking_state_changed", unsubDucking);
    removeEventListener("librespot_event", unsubLibre);
    removeEventListener("track_metadata", unsubTrackMeta);
    removeEventListener("playback_speed_changed", unsubPlaybackSpeed);
    removeEventListener("travel_mode_changed", unsubTravelMode);
  };
}

function subscribeSystemEvents(cur: () => QamSubscriptionHandlers): () => void {
  const unsubPrompt = addEventListener<[SoundtrackPromptPayload]>("soundtrack_prompt_switch", (data) => {
    try {
      const gameName = data?.app_name ? ` for ${data.app_name}` : "";
      toaster.toast({ title: "Deckify Soundtrack", body: `Soundtrack ready${gameName}. Open Deckify to switch.`, duration: 4500 });
    } catch (err: unknown) {
      console.debug("[Deckify QAM] soundtrack_prompt_switch toast failed", err);
    }
  });
  const unsubDock = addEventListener<[DockAudioPayload]>("dock_audio_switched", (data) =>
    showDockAudioToast(data, cur().dockToastEnabledRef.current),
  );
  const unsubResilience = addEventListener<[ResilienceStatusInfo]>("resilience_status", (data) => {
    if (data && typeof data === "object") cur().setResilienceStatus(data);
  });
  const unsubEco = addEventListener<[unknown]>("eco_status_changed", (data) => {
    if (data && typeof data === "object") {
      const nextEco = data as EcoStatusInfo;
      cur().setEcoStatus(nextEco);
      runtimeState.cachedAnimationsSuspended = Boolean(nextEco.animations_suspended);
      applyThemeBusSync();
    }
  });
  const unsubRestored = addEventListener<[SessionRestoredPayload]>("session_restored", (data) => {
    try {
      if (!data || data.toast_enabled === false || cur().resilienceToastEnabledRef.current === false) return;
      const trackLabel = data.track_name
        ? `${data.track_name}${data.artist ? ` — ${data.artist}` : ""}`
        : "previous session";
      toaster.toast({ title: "Deckify", body: `Resumed ${trackLabel}`, duration: 3000 });
    } catch (err: unknown) {
      console.debug("[Deckify QAM] session_restored toast failed", err);
    }
  });
  const syncOutboxCounts = (data: OutboxCountsPayload | undefined) => {
    if (!data || typeof data !== "object") return;
    if (typeof data.pending_count === "number") cur().setOutboxPendingCount(Math.max(0, data.pending_count));
    if (typeof data.failed_count === "number") cur().setOutboxFailedCount(Math.max(0, data.failed_count));
  };
  const unsubOutboxReady = addEventListener<[OutboxCountsPayload]>("offline_outbox_ready", syncOutboxCounts);
  const unsubOutboxUpdated = addEventListener<[OutboxCountsPayload]>("offline_outbox_updated", syncOutboxCounts);
  return () => {
    removeEventListener("soundtrack_prompt_switch", unsubPrompt);
    removeEventListener("dock_audio_switched", unsubDock);
    removeEventListener("resilience_status", unsubResilience);
    removeEventListener("eco_status_changed", unsubEco);
    removeEventListener("session_restored", unsubRestored);
    removeEventListener("offline_outbox_ready", unsubOutboxReady);
    removeEventListener("offline_outbox_updated", unsubOutboxUpdated);
  };
}

function useQamEventSubscriptions(h: QamSubscriptionHandlers): void {
  const handlersRef = useRef(h);
  handlersRef.current = h;

  useEffect(() => {
    const cur = () => handlersRef.current;
    backendGetDuckingState()
      .then((state) => {
        if (!state) return;
        cur().setIsDucked(Boolean(state.is_ducked));
        cur().setHasGameOverride(Boolean(state.has_game_override));
        if (typeof state.effective_volume === "number") cur().setEffectiveVolume(state.effective_volume);
      })
      .catch((err: unknown) => console.debug("[Deckify QAM] getDuckingState failed", err));

    activeGameListeners.add(cur().setActiveGameAppId);
    cur().setActiveGameAppId(runtimeState.currentRunningAppId);
    const cleanupPlayback = subscribePlaybackEvents(cur);
    const cleanupSystem = subscribeSystemEvents(cur);

    return () => {
      activeGameListeners.delete(handlersRef.current.setActiveGameAppId);
      cleanupPlayback();
      cleanupSystem();
    };
  }, []);
}

const OVERLAY_POSITIONS = ["top-left", "top-right", "bottom-left", "bottom-right"] as const;
const OVERLAY_POSITION_LABELS: Record<string, string> = {
  "top-left": "Top Left",
  "top-right": "Top Right",
  "bottom-left": "Bottom Left",
  "bottom-right": "Bottom Right",
};

interface QamOverlayControlsProps {
  settings: EngineSettings;
  setSettings: React.Dispatch<React.SetStateAction<EngineSettings>>;
}

const QamOverlayDetails: FC<QamOverlayControlsProps> = ({ settings, setSettings }) => {
  const autoHideSec = settings.overlay_autohide_duration_s ?? 6;
  const positions = SETTINGS_META["overlay.overlay_position"]?.options ?? [...OVERLAY_POSITIONS];
  const defaultPosition = (SETTINGS_META["overlay.overlay_position"]?.default as string) || "top-right";

  return (
    <>
      <PanelSectionRow>
        <DropdownItem
          label="Overlay Position"
          rgOptions={positions.map((pos) => ({
            data: pos,
            label: OVERLAY_POSITION_LABELS[pos] ?? pos,
          }))}
          selectedOption={settings.overlay_position || defaultPosition}
          onChange={async (opt) => {
            setSettings((prev) => ({ ...prev, overlay_position: opt.data }));
            await backendSetSetting("overlay_position", opt.data);
          }}
        />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField
          label={`Auto-Hide Overlay (${autoHideSec}s)`}
          description={`Fades out ${autoHideSec}s after track starts or resumes`}
          checked={Boolean(settings.overlay_autohide)}
          onChange={async (val) => {
            setSettings((prev) => ({ ...prev, overlay_autohide: val }));
            await backendSetSetting("overlay_autohide", val);
          }}
        />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField
          label="Show Progress Bar"
          description="2px progress line at bottom of overlay"
          checked={Boolean(settings.overlay_show_progress)}
          onChange={async (val) => {
            setSettings((prev) => ({ ...prev, overlay_show_progress: val }));
            await backendSetSetting("overlay_show_progress", val);
          }}
        />
      </PanelSectionRow>
      <PanelSectionRow>
        <ToggleField
          label="Overlay Lyrics"
          description="Show live synced lyric line in HUD"
          checked={Boolean(settings.overlay_lyrics_enabled)}
          onChange={async (val) => {
            runtimeState.cachedOverlayLyricsEnabled = val;
            setSettings((prev) => ({ ...prev, overlay_lyrics_enabled: val }));
            await backendSetSetting("overlay_lyrics_enabled", val);
          }}
        />
      </PanelSectionRow>
    </>
  );
};

const QamOverlayControls: FC<QamOverlayControlsProps> = ({ settings, setSettings }) => (
  <>
    <PanelSectionRow>
      <ToggleField
        label="In-Game Overlay (HUD)"
        description={settings.overlay_enabled ? "Visible during gameplay" : "Disabled"}
        checked={Boolean(settings.overlay_enabled)}
        onChange={async (val) => {
          setSettings((prev) => ({ ...prev, overlay_enabled: val }));
          await backendSetSetting("overlay_enabled", val);
        }}
      />
    </PanelSectionRow>
    {settings.overlay_enabled && <QamOverlayDetails settings={settings} setSettings={setSettings} />}
  </>
);

interface QamOfflineOutboxCardProps {
  pendingCount: number;
  failedCount: number;
  busy: boolean;
  onSync: () => void;
  onClear: () => void;
}

const QamOfflineOutboxCard: FC<QamOfflineOutboxCardProps> = ({
  pendingCount,
  failedCount,
  busy,
  onSync,
  onClear,
}) => {
  const { t } = useTranslation();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  if (pendingCount <= 0 && failedCount <= 0) return null;
  return (
    <PanelSectionRow>
      <div
        data-testid="qam-offline-outbox"
        style={{
          ...QAM_CARD_STYLE,
          border: failedCount > 0
            ? "1px solid rgba(229, 72, 77, 0.45)"
            : "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)",
          display: "flex",
          flexDirection: "column",
          gap: 6,
          width: "100%",
        }}
      >
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--deckify-accent, #1DB954)" }}>
          {t("settings.offlineQueueTitle")}
        </div>
        <div style={{ fontSize: 12, opacity: 0.85 }}>
          {failedCount > 0
            ? t("settings.offlineQueueFailedError", { count: failedCount })
            : t("settings.offlineQueuePendingSummary", { count: pendingCount })}
        </div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, width: "100%" }}>
          <DialogButton
            data-testid="qam-outbox-sync-btn"
            disabled={busy || pendingCount === 0}
            onClick={onSync}
            {...gamepadFocusProps("sync", focusedKey, setFocusedKey, {
              flex: 1,
              minHeight: 38,
              fontSize: 12,
              fontWeight: 700,
              color: "var(--deckify-accent, #1DB954)",
            })}
          >
            {busy ? t("settings.offlineQueueSyncing") : t("settings.offlineQueueSyncNow")}
          </DialogButton>
          <DialogButton
            data-testid="qam-outbox-clear-btn"
            disabled={busy}
            onClick={onClear}
            {...gamepadFocusProps("clear", focusedKey, setFocusedKey, {
              minWidth: "auto",
              minHeight: 38,
              padding: "0 12px",
              fontSize: 12,
              fontWeight: 600,
            })}
          >
            {t("settings.offlineQueueClear")}
          </DialogButton>
        </Focusable>
      </div>
    </PanelSectionRow>
  );
};

interface QamTvLayoutOverrideProps {
  currentOverride: TvLayoutOverride;
  onSelect: (optId: TvLayoutOverride) => void;
}

const QamTvLayoutOverride: FC<QamTvLayoutOverrideProps> = ({ currentOverride, onSelect }) => {
  const { t } = useTranslation();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const options: Array<{ id: TvLayoutOverride; label: string }> = [
    { id: "auto", label: t("qam.tvLayoutAuto") },
    { id: "tv", label: t("qam.tvLayoutTv") },
    { id: "handheld", label: t("qam.tvLayoutHandheld") },
  ];

  return (
    <PanelSectionRow>
      <div data-testid="qam-tv-layout-override" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 4 }}>
        <div style={{ fontSize: 12, fontWeight: 600, opacity: 0.9 }}>{t("qam.tvLayoutOverride")}</div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, width: "100%" }}>
          {options.map((opt) => {
            const active = currentOverride === opt.id;
            return (
              <DialogButton
                key={opt.id}
                data-testid={`qam-tv-override-${opt.id}`}
                onClick={() => onSelect(opt.id)}
                {...gamepadFocusProps(opt.id, focusedKey, setFocusedKey, {
                  flex: 1,
                  minWidth: "auto",
                  minHeight: 32,
                  padding: "3px 8px",
                  fontSize: 11,
                  fontWeight: 700,
                  borderRadius: 8,
                  border: active
                    ? "1px solid var(--deckify-accent, #1DB954)"
                    : "1px solid rgba(255,255,255,0.10)",
                  background: active
                    ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.24)"
                    : "rgba(255,255,255,0.06)",
                  color: active ? "var(--deckify-accent, #1DB954)" : "#fff",
                })}
              >
                {opt.label}
              </DialogButton>
            );
          })}
        </Focusable>
      </div>
    </PanelSectionRow>
  );
};

interface QamStatusBannerProps {
  fsmState: FsmState;
  fsmReason: string | null;
  deviceScope: "local" | "remote";
  remoteDeviceName: string | null;
  activeBackend: string;
  switchingToDeck: boolean;
  error: string | null;
  onRefreshStatus: () => void;
  onStartEngine: () => void;
  onSwitchToDeck: () => void;
}

const QamStatusBanner: FC<QamStatusBannerProps> = ({
  fsmState,
  fsmReason,
  deviceScope,
  remoteDeviceName,
  activeBackend,
  switchingToDeck,
  error,
  onRefreshStatus,
  onStartEngine,
  onSwitchToDeck,
}) => {
  const { t } = useTranslation();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const isRateLimited = fsmState === "reconnecting" && fsmReason === "rate_limited";
  const showPill = isDegradedFsmState(fsmState) || (deviceScope === "remote" && Boolean(remoteDeviceName));
  const showSwitchToDeck = !isDegradedFsmState(fsmState) && deviceScope === "remote" && Boolean(remoteDeviceName);

  return (
    <>
      {showPill && (
        <>
          <PanelSectionRow>
            <PlaybackStatusPill
              state={fsmState}
              reason={fsmReason}
              deviceScope={deviceScope}
              deviceName={remoteDeviceName}
              onRetry={
                isRateLimited
                  ? undefined
                  : () => {
                      if (activeBackend === "spotify_client" || fsmState === "offline") {
                        onRefreshStatus();
                      } else {
                        onStartEngine();
                      }
                    }
              }
              compact
            />
          </PanelSectionRow>
          {showSwitchToDeck && (
            <PanelSectionRow>
              <Focusable flow-children="horizontal" style={{ display: "flex", alignItems: "center", width: "100%" }}>
                <DialogButton
                  data-testid="qam-switch-to-deck-btn"
                  aria-label={t("qam.switchToDeck")}
                  disabled={switchingToDeck}
                  onClick={onSwitchToDeck}
                  {...gamepadFocusProps("switch", focusedKey, setFocusedKey, {
                    minHeight: 44,
                    width: "100%",
                    fontSize: 12,
                    fontWeight: 700,
                    lineHeight: 1.5,
                    border: "1px solid var(--deckify-accent, #1DB954)",
                    background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
                  })}
                >
                  {switchingToDeck ? t("qam.switching") : t("qam.switchToDeck")}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>
          )}
        </>
      )}
      {error && (
        <PanelSectionRow>
          <Field label="Error">
            <span style={{ color: "#ff4444", fontSize: 12 }}>{error}</span>
          </Field>
        </PanelSectionRow>
      )}
    </>
  );
};

interface PendingClientIdInfo {
  maskedClientId: string;
  expiresInSeconds: number;
}

interface QamAuthAndAlertsProps {
  authenticated: boolean;
  needsReauth: boolean;
  qrUrl: string | null;
  onStartLogin: () => void;
  pendingClientId: PendingClientIdInfo | null;
  onConfirmPendingClientId: () => void;
  onRejectPendingClientId: () => void;
  resilienceStatus: ResilienceStatusInfo | null;
  resiliencePromptHeldEnabled: boolean;
  onRestoreBookmark: () => void;
  ecoSleepVisible: boolean;
  onWakeAndPlay: () => void;
}

const QamEcoSleepBanner: FC<{ onWakeAndPlay: () => void }> = ({ onWakeAndPlay }) => {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  return (
    <PanelSectionRow>
      <div
        style={{
          ...QAM_CARD_STYLE,
          padding: "10px 12px",
          border: "1px solid rgba(255, 193, 7, 0.35)",
          display: "flex",
          flexDirection: "column",
          gap: 6,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 16, fontWeight: 700, color: "#FFD54F" }}>
          <FaMoon size={14} />
          <span>Eco-Sleep Active</span>
        </div>
        <div style={{ fontSize: 14, opacity: 0.8, lineHeight: 1.4 }}>
          Engine paused on battery to save power. Press Play to wake.
        </div>
        <DialogButton
          onClick={onWakeAndPlay}
          {...gamepadFocusProps("wake", focusedKey, setFocusedKey, {
            minHeight: 44,
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            fontSize: 12,
            fontWeight: 700,
            color: "var(--deckify-accent, #1DB954)",
          })}
        >
          <FaPlay size={12} />
          <span>Wake &amp; Play</span>
        </DialogButton>
      </div>
    </PanelSectionRow>
  );
};

const QamAuthAndAlerts: FC<QamAuthAndAlertsProps> = ({
  authenticated,
  needsReauth,
  qrUrl,
  onStartLogin,
  pendingClientId,
  onConfirmPendingClientId,
  onRejectPendingClientId,
  resilienceStatus,
  resiliencePromptHeldEnabled,
  onRestoreBookmark,
  ecoSleepVisible,
  onWakeAndPlay,
}) => {
  const heldBookmark = resilienceStatus?.held_bookmark;
  const bookmarkDesc = heldBookmark?.track_name
    ? `${heldBookmark.track_name}${heldBookmark.artist ? ` — ${heldBookmark.artist}` : ""}`
    : resilienceStatus?.held_reason === "remote_active"
    ? "Yielded to active remote device"
    : "Saved playback bookmark";

  return (
    <>
      {(!authenticated || needsReauth) && (
        <>
          <PanelSectionRow>
            <div style={{ width: "100%", boxSizing: "border-box", padding: "6px 0", textAlign: "center" }}>
              <p style={{ fontSize: 12, opacity: 0.8, margin: qrUrl ? "0 0 8px 0" : 0 }}>
                {authenticated && needsReauth
                  ? "Spotify permissions updated. Scan QR to reconnect:"
                  : needsReauth
                  ? "Session expired. Scan QR to reconnect:"
                  : "Log in with Spotify on mobile:"}
              </p>
              {qrUrl && (
                <div style={{ display: "inline-block", padding: 8, background: "#fff", borderRadius: 8 }}>
                  <QRCodeSVG value={qrUrl} size={140} />
                </div>
              )}
            </div>
          </PanelSectionRow>
          {pendingClientId && (
            <PanelSectionRow>
              <div
                data-testid="qam-pending-client-id-banner"
                style={{
                  ...QAM_CARD_STYLE,
                  padding: "10px 12px",
                  border: "1px solid rgba(29, 185, 84, 0.45)",
                  display: "flex",
                  flexDirection: "column",
                  gap: 6,
                }}
              >
                <div style={{ fontSize: 13, fontWeight: 700, lineHeight: 1.35 }}>
                  Confirm Spotify Client ID from your phone?
                </div>
                <div style={{ fontSize: 12, opacity: 0.85, lineHeight: 1.4 }}>
                  Client ID {pendingClientId.maskedClientId} was entered on the mobile
                  login page. It is only saved if you confirm here.
                </div>
                <Focusable
                  flow-children="horizontal"
                  style={{ display: "flex", gap: 6, width: "100%" }}
                >
                  <DialogButton
                    data-testid="qam-pending-client-id-confirm"
                    onClick={onConfirmPendingClientId}
                    style={{ flex: 1, minWidth: "auto", minHeight: 36, fontSize: 12, fontWeight: 700 }}
                  >
                    Confirm &amp; Save
                  </DialogButton>
                  <DialogButton
                    data-testid="qam-pending-client-id-reject"
                    onClick={onRejectPendingClientId}
                    style={{ flex: 1, minWidth: "auto", minHeight: 36, fontSize: 12, fontWeight: 700 }}
                  >
                    Reject
                  </DialogButton>
                </Focusable>
              </div>
            </PanelSectionRow>
          )}
          {!qrUrl && (
            <PanelSectionRow>
              <ButtonItem layout="below" onClick={onStartLogin}>Show Login QR Code</ButtonItem>
            </PanelSectionRow>
          )}
        </>
      )}
      {heldBookmark && resiliencePromptHeldEnabled && (
        <PanelSectionRow>
          <ButtonItem layout="below" description={bookmarkDesc} onClick={onRestoreBookmark}>
            Resume Bookmark
          </ButtonItem>
        </PanelSectionRow>
      )}
      {ecoSleepVisible && <QamEcoSleepBanner onWakeAndPlay={onWakeAndPlay} />}
    </>
  );
};

interface QamTransportRowProps {
  isPlaying: boolean;
  shuffleState: boolean;
  repeatState: "off" | "context" | "track";
  isLiked: boolean;
  onToggleShuffle: () => void;
  onPrev: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
}

const QamTransportRow: FC<QamTransportRowProps> = ({
  isPlaying,
  shuffleState,
  repeatState,
  isLiked,
  onToggleShuffle,
  onPrev,
  onPlayPause,
  onNext,
  onCycleRepeat,
  onToggleLike,
}) => {
  const { t } = useTranslation();
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  const [voiceAvailable, setVoiceAvailable] = useState<boolean>(false);
  const [voiceEnabled, setVoiceEnabled] = useState<boolean>(false);
  const [voiceListening, setVoiceListening] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    const statusPromise = rpcClient.getVoiceSearchStatus?.();
    if (statusPromise && typeof statusPromise.then === "function") {
      void statusPromise
        .then((res) => {
          if (cancelled || !res || typeof res !== "object") return;
          setVoiceAvailable(Boolean(res.available));
          setVoiceEnabled(Boolean(res.enabled));
          setVoiceListening(res.state === "listening");
        })
        .catch(() => {});
    }
    const unsubVoice = addEventListener<[{ state?: string; source?: string; action?: string; query?: string; reason?: string }]>("voice_search_state", (payload) => {
      if (cancelled || !payload || typeof payload !== "object") return;
      setVoiceListening(payload.state === "listening");
    });
    return () => {
      cancelled = true;
      removeEventListener("voice_search_state", unsubVoice);
    };
  }, []);

  const voiceUnavailable = !voiceAvailable || !voiceEnabled;
  const handleVoicePress = () => {
    if (voiceUnavailable) {
      try {
        toaster.toast({
          title: t("voiceSearch.title"),
          body: `${t("voiceSearch.unavailable")} — ${t("voiceSearch.unavailableHint")}`,
          duration: 3500,
        });
      } catch {
        // Ignore toast errors in headless/test environments.
      }
      return;
    }
    if (voiceListening) {
      void rpcClient.stopVoiceSearch?.()?.catch(() => {});
      return;
    }
    void rpcClient.startVoiceSearch?.("qam")?.catch(() => {
      try {
        toaster.toast({
          title: t("voiceSearch.title"),
          body: t("voiceSearch.unavailableHint"),
          duration: 3500,
        });
      } catch {
        // Ignore toast errors.
      }
    });
  };

  const blurAnd = (fn: () => void) => (e?: ButtonClickEvent) => {
    (e?.currentTarget as { blur?: () => void } | null)?.blur?.();
    fn();
  };
  return (
    <PanelSectionRow>
      <Focusable
        data-deckify-qam-transport="true"
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 6,
          alignItems: "center",
          width: "100%",
          padding: "2px 0",
        }}
        flow-children="horizontal"
      >
        <DialogButton
          aria-label="Shuffle"
          onClick={blurAnd(onToggleShuffle)}
          {...gamepadFocusProps("shuffle", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            background: shuffleState ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255, 255, 255, 0.05)",
            border: shuffleState ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.55)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: shuffleState ? "var(--deckify-accent, #1DB954)" : undefined,
          })}
        >
          <FaRandom size={13} />
        </DialogButton>
        <DialogButton
          aria-label="Previous"
          onClick={blurAnd(onPrev)}
          {...gamepadFocusProps("prev", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 38,
            padding: "7px 12px",
            borderRadius: 8,
            background: "rgba(255, 255, 255, 0.07)",
            border: "1px solid rgba(255, 255, 255, 0.10)",
          })}
        >
          <FaStepBackward size={13} />
        </DialogButton>
        <DialogButton
          aria-label={isPlaying ? "Pause" : "Play"}
          onClick={blurAnd(onPlayPause)}
          {...gamepadFocusProps("play", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 40,
            padding: "8px 18px",
            borderRadius: 999,
            background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.22)",
            border: "1px solid var(--deckify-accent, #1DB954)",
            color: "var(--deckify-accent, #1DB954)",
          })}
        >
          {isPlaying ? <FaPause size={14} /> : <FaPlay size={14} />}
        </DialogButton>
        <DialogButton
          aria-label="Next"
          onClick={blurAnd(onNext)}
          {...gamepadFocusProps("next", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 38,
            padding: "7px 12px",
            borderRadius: 8,
            background: "rgba(255, 255, 255, 0.07)",
            border: "1px solid rgba(255, 255, 255, 0.10)",
          })}
        >
          <FaStepForward size={13} />
        </DialogButton>
        <DialogButton
          aria-label="Repeat"
          onClick={blurAnd(onCycleRepeat)}
          {...gamepadFocusProps("repeat", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            background: repeatState !== "off" ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255, 255, 255, 0.05)",
            border: repeatState !== "off" ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.55)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: repeatState !== "off" ? "var(--deckify-accent, #1DB954)" : undefined,
          })}
        >
          <FaRedo size={13} />
          {repeatState === "track" && <span style={{ fontSize: 9, fontWeight: 700, marginLeft: 2 }}>1</span>}
        </DialogButton>
        <DialogButton
          aria-label={isLiked ? "Unlike" : "Like"}
          onClick={blurAnd(onToggleLike)}
          {...gamepadFocusProps("like", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            background: isLiked ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)" : "rgba(255, 255, 255, 0.05)",
            border: isLiked ? "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.55)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: isLiked ? "var(--deckify-accent, #1DB954)" : undefined,
          })}
        >
          {isLiked ? <FaHeart size={13} /> : <FaRegHeart size={13} />}
        </DialogButton>
        <DialogButton
          data-testid="qam-voice-search-btn"
          aria-label={voiceUnavailable ? t("voiceSearch.unavailable") : voiceListening ? t("voiceSearch.tapToStop") : t("voiceSearch.title")}
          onClick={blurAnd(handleVoicePress)}
          {...gamepadFocusProps("voice", focusedKey, setFocusedKey, {
            minWidth: "auto",
            minHeight: 36,
            padding: "6px 10px",
            borderRadius: 8,
            opacity: voiceUnavailable ? 0.45 : 1,
            background: voiceListening ? "rgba(229, 72, 77, 0.22)" : "rgba(255, 255, 255, 0.05)",
            border: voiceListening ? "1px solid rgba(229, 72, 77, 0.65)" : "1px solid rgba(255, 255, 255, 0.08)",
            color: voiceListening ? "#ff7b7b" : "var(--deckify-accent, #1DB954)",
          })}
        >
          {voiceListening ? (
            <FaStop size={12} />
          ) : voiceUnavailable ? (
            <FaMicrophoneSlash size={13} />
          ) : (
            <FaMicrophone size={13} />
          )}
        </DialogButton>
      </Focusable>
    </PanelSectionRow>
  );
};

interface QamMiniPlayerProps {
  trackMeta: TrackMeta | null;
  isPlaying: boolean;
  serverPositionMs: number;
  durationMs: number;
  isPodcast: boolean;
  playbackSpeed: number;
  shuffleState: boolean;
  repeatState: "off" | "context" | "track";
  isLiked: boolean;
  onSeekCommit: (targetMs: number) => Promise<void>;
  onCycleSpeed: () => void;
  onToggleShuffle: () => void;
  onPrev: () => void;
  onPlayPause: () => void;
  onNext: () => void;
  onCycleRepeat: () => void;
  onToggleLike: () => void;
}

const QamPodcastControls: FC<{
  playbackSpeed: number;
  onSeekDelta: (delta: number) => void;
  onCycleSpeed: () => void;
}> = ({ playbackSpeed, onSeekDelta, onCycleSpeed }) => {
  const [focusedKey, setFocusedKey] = useState<string | null>(null);
  return (
    <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 4 }}>
      <DialogButton onClick={() => onSeekDelta(-15)} {...gamepadFocusProps("back15", focusedKey, setFocusedKey, { minWidth: "auto", padding: "4px 10px", fontSize: 11 })}>
        -15s
      </DialogButton>
      <DialogButton
        onClick={onCycleSpeed}
        {...gamepadFocusProps("speed", focusedKey, setFocusedKey, {
          width: "auto",
          minWidth: "auto",
          minHeight: 36,
          padding: "4px 8px",
          fontSize: 12,
          fontWeight: 700,
          ...(playbackSpeed !== 1.0 ? { color: "var(--deckify-accent, #1DB954)", border: "1px solid var(--deckify-accent, #1DB954)" } : {}),
        })}
      >
        {formatPlaybackSpeed(playbackSpeed)}
      </DialogButton>
      <DialogButton onClick={() => onSeekDelta(15)} {...gamepadFocusProps("fwd15", focusedKey, setFocusedKey, { minWidth: "auto", padding: "4px 10px", fontSize: 11 })}>
        +15s
      </DialogButton>
    </Focusable>
  );
};

/**
 * Leaf component that owns usePlaybackClock so 1 Hz ticks and scrubbing never
 * re-render the QuickAccessMenu root (APP-18, D-06).
 */
const QamProgressLeaf: FC<{
  serverPositionMs: number;
  isPlaying: boolean;
  durationMs: number;
  trackId: string | undefined;
  mediaType?: string | null;
  isPodcast: boolean;
  playbackSpeed: number;
  onSeekCommit: (targetMs: number) => Promise<void>;
  onCycleSpeed: () => void;
}> = ({
  serverPositionMs,
  isPlaying,
  durationMs,
  trackId,
  mediaType,
  isPodcast,
  playbackSpeed,
  onSeekCommit,
  onCycleSpeed,
}) => {
  const clock = usePlaybackClock({
    serverPositionMs,
    isPlaying,
    durationMs,
    trackId,
    onSeekCommit,
  });
  const durationSec = Math.floor(durationMs / 1000);
  const positionSec = Math.floor(clock.positionMs / 1000);
  const progressPct = durationMs > 0 ? Math.min(100, Math.max(0, (clock.positionMs / durationMs) * 100)) : 0;

  if (durationSec <= 0 && mediaType === "dj_interlude") {
    return (
      <PanelSectionRow>
        <div style={{ width: "100%", padding: "4px 0" }}>
          <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.7, marginBottom: 4 }}>
            <span>{formatMs(positionSec * 1000)}</span>
            <span>DJ X</span>
          </div>
          <div style={{ width: "100%", height: 4, borderRadius: 2, background: "rgba(255, 255, 255, 0.2)", overflow: "hidden" }}>
            <div
              style={{
                width: `${Math.min(100, Math.max(8, ((positionSec * 1000) / 25000) * 100))}%`,
                height: "100%",
                background: "var(--deckify-accent, #1DB954)",
                borderRadius: 2,
                transition: "width 0.25s linear",
              }}
            />
          </div>
        </div>
      </PanelSectionRow>
    );
  }
  if (durationSec <= 0) return null;

  return (
    <PanelSectionRow>
      <div style={{ width: "100%" }}>
        <div
          aria-hidden="true"
          style={{
            height: 2,
            width: "100%",
            borderRadius: 2,
            background: "rgba(255, 255, 255, 0.12)",
            overflow: "hidden",
            marginBottom: 4,
          }}
        >
          <div
            style={{
              height: "100%",
              width: `${progressPct.toFixed(2)}%`,
              background: "var(--deckify-accent, #1DB954)",
              transition: isPlaying ? "width 250ms linear" : "none",
            }}
          />
        </div>
        <SliderField
          label={`${formatMs(positionSec * 1000)} / ${formatMs(durationMs)}`}
          value={positionSec}
          min={0}
          max={durationSec}
          step={1}
          onChange={(sec) => clock.scrubTo(sec * 1000)}
        />
        {isPodcast && (
          <QamPodcastControls
            playbackSpeed={playbackSpeed}
            onSeekDelta={(delta) => clock.scrubDelta(delta * 1000)}
            onCycleSpeed={onCycleSpeed}
          />
        )}
      </div>
    </PanelSectionRow>
  );
};

const QamMiniPlayer: FC<QamMiniPlayerProps> = (props) => {
  const { trackMeta, isPlaying, serverPositionMs, durationMs, isPodcast, playbackSpeed } = props;
  if (!trackMeta?.name) return null;

  const artworkUrl = trackMeta.artwork_url || trackMeta.image_url;

  return (
    <>
      <PanelSectionRow>
        <Field
          label={trackMeta.name}
          description={`${trackMeta.artist || "Unknown"}${trackMeta.album ? ` — ${trackMeta.album}` : ""}`}
          icon={
            artworkUrl ? (
              <DeckifyImage
                src={artworkUrl}
                width={38}
                height={38}
                style={{
                  borderRadius: 6,
                  objectFit: "cover",
                  border: "1px solid rgba(255, 255, 255, 0.14)",
                }}
              />
            ) : (
              <FaMusic size={24} color="var(--deckify-accent, #1DB954)" />
            )
          }
        >
          <span style={{ fontSize: 11, color: isPlaying ? "var(--deckify-accent, #1DB954)" : "#888" }}>
            {isPlaying ? "Playing" : "Paused"}
          </span>
        </Field>
      </PanelSectionRow>
      <QamProgressLeaf
        serverPositionMs={serverPositionMs}
        isPlaying={isPlaying}
        durationMs={durationMs}
        trackId={trackMeta.track_id || trackMeta.id}
        mediaType={trackMeta.media_type}
        isPodcast={isPodcast}
        playbackSpeed={playbackSpeed}
        onSeekCommit={props.onSeekCommit}
        onCycleSpeed={props.onCycleSpeed}
      />
      <QamTransportRow
        isPlaying={isPlaying}
        shuffleState={props.shuffleState}
        repeatState={props.repeatState}
        isLiked={props.isLiked}
        onToggleShuffle={props.onToggleShuffle}
        onPrev={props.onPrev}
        onPlayPause={props.onPlayPause}
        onNext={props.onNext}
        onCycleRepeat={props.onCycleRepeat}
        onToggleLike={props.onToggleLike}
      />
    </>
  );
};

interface QamPinnedStripProps {
  pinnedPlaylists: PinnedPlaylistItem[];
  activeContextUri: string | null;
  onQuickPlayPinned: (pill: PinnedPlaylistItem) => void;
}

const QamPinnedStrip: FC<QamPinnedStripProps> = ({ pinnedPlaylists, activeContextUri, onQuickPlayPinned }) => {
  if (pinnedPlaylists.length === 0) return null;
  return (
    <PanelSectionRow>
      <Focusable
        flow-children="horizontal"
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          gap: 6,
          padding: "2px 2px",
          width: "100%",
          maxWidth: "100%",
          minWidth: 0,
          boxSizing: "border-box",
        }}
      >
        {pinnedPlaylists.map((pill) => {
          const fallbackIcon =
            pill.type === "liked_songs" ? (
              <FaHeart size={12} color="var(--deckify-accent, #1DB954)" />
            ) : pill.type === "album" ? (
              <FaCompactDisc size={12} color="rgba(255,255,255,0.6)" />
            ) : (
              <FaMusic size={12} color="rgba(255,255,255,0.6)" />
            );
          return (
            <PinnedPill
              key={pill.uri}
              pill={pill}
              isActive={activeContextUri === pill.uri}
              fallbackIcon={fallbackIcon}
              onClick={() => onQuickPlayPinned(pill)}
            />
          );
        })}
      </Focusable>
    </PanelSectionRow>
  );
};

interface QamSecondaryControlsProps {
  hasTrack: boolean;
  volume: number;
  isDucked: boolean;
  hasGameOverride: boolean;
  effectiveVolume: number | null;
  onVolumeChange: (val: number) => void;
  activeGameAppId: number | null;
  onQuickBind: () => void;
  travelModeEnabled: boolean;
  onTravelModeChange: (val: boolean) => void;
  controlsExpanded: boolean;
  onToggleControlsExpanded: () => void;
  devices: SpotifyDevice[];
  activeDeviceId: string | null;
  onTransfer: (opt: { data: string; label: string }) => void;
  currentTvOverride: TvLayoutOverride;
  onSelectTvOverride: (optId: TvLayoutOverride) => void;
  settings: EngineSettings;
  setSettings: React.Dispatch<React.SetStateAction<EngineSettings>>;
  activeBackend: string;
  running: boolean;
  toggling: boolean;
  audioStreamInfo: AudioStreamInfo | null;
  onToggleEngine: (enable: boolean) => void;
}

const QamVolumeRow: FC<{
  volume: number;
  isDucked: boolean;
  hasGameOverride: boolean;
  effectiveVolume: number | null;
  onVolumeChange: (val: number) => void;
}> = ({ volume, isDucked, hasGameOverride, effectiveVolume, onVolumeChange }) => {
  const { t } = useTranslation();
  return (
    <PanelSectionRow>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", width: "100%", marginBottom: 4 }}>
        <span style={{ fontSize: 13, fontWeight: 600 }}>{t("qam.volume")}</span>
        {(isDucked || hasGameOverride) && (
          <span
            style={{
              background: "var(--deckify-accent, #1db954)",
              color: "#000",
              fontSize: 10,
              fontWeight: 800,
              padding: "2px 6px",
              borderRadius: 4,
              letterSpacing: "0.5px",
            }}
          >
            {isDucked ? "DUCKED" : "GAME VOL"}
          </span>
        )}
      </div>
      <SliderField
        label=""
        value={(isDucked || hasGameOverride) && effectiveVolume != null ? effectiveVolume : volume}
        min={0}
        max={100}
        step={1}
        showValue
        valueSuffix="%"
        onChange={onVolumeChange}
      />
    </PanelSectionRow>
  );
};

const QamBindGameRow: FC<{ activeGameAppId: number | null; onQuickBind: () => void }> = ({
  activeGameAppId,
  onQuickBind,
}) =>
  activeGameAppId !== null ? (
    <PanelSectionRow>
      <ButtonItem layout="below" onClick={onQuickBind}>
        <span
          style={{
            display: "inline-flex",
            alignItems: "center",
            justifyContent: "center",
            gap: 8,
            color: "var(--deckify-accent, #1DB954)",
            fontSize: 12,
            fontWeight: 700,
          }}
        >
          <FaPlus />
          <span>Bind current music to game</span>
        </span>
      </ButtonItem>
    </PanelSectionRow>
  ) : null;

const QamDeviceAndEngineRows: FC<{
  devices: SpotifyDevice[];
  activeDeviceId: string | null;
  onTransfer: (opt: { data: string; label: string }) => void;
  activeBackend: string;
  running: boolean;
  toggling: boolean;
  audioStreamInfo: AudioStreamInfo | null;
  onToggleEngine: (enable: boolean) => void;
}> = ({ devices, activeDeviceId, onTransfer, activeBackend, running, toggling, audioStreamInfo, onToggleEngine }) => (
  <>
    {devices.length > 0 && (
      <PanelSectionRow>
        <DropdownItem
          label="Playback Device"
          rgOptions={devices.map((d) => ({ data: d.id, label: `${d.name}${d.is_active ? " (Active)" : ""}` }))}
          selectedOption={activeDeviceId || devices.find((d) => d.is_active)?.id || devices[0]?.id}
          onChange={onTransfer}
        />
      </PanelSectionRow>
    )}
    <PanelSectionRow>
      <ToggleField
        label={activeBackend === "spotify_client" ? "Spotify Client" : "librespot Engine"}
        description={running ? `Running${audioStreamInfo?.format_label ? ` · ${audioStreamInfo.format_label}` : ""}` : "Stopped"}
        checked={running}
        disabled={toggling}
        onChange={onToggleEngine}
      />
    </PanelSectionRow>
  </>
);

const QamIdleSecondaryControls: FC<{
  props: QamSecondaryControlsProps;
  travelRow: ReactNode;
  openRow: ReactNode;
}> = ({ props, travelRow, openRow }) => (
  <>
    {openRow}
    <QamDeviceAndEngineRows
      devices={[]}
      activeDeviceId={props.activeDeviceId}
      onTransfer={props.onTransfer}
      activeBackend={props.activeBackend}
      running={props.running}
      toggling={props.toggling}
      audioStreamInfo={props.audioStreamInfo}
      onToggleEngine={props.onToggleEngine}
    />
    {travelRow}
    <QamTvLayoutOverride currentOverride={props.currentTvOverride} onSelect={props.onSelectTvOverride} />
    <QamBindGameRow activeGameAppId={props.activeGameAppId} onQuickBind={props.onQuickBind} />
    {props.devices.length > 0 && (
      <PanelSectionRow>
        <DropdownItem
          label="Playback Device"
          rgOptions={props.devices.map((d) => ({ data: d.id, label: `${d.name}${d.is_active ? " (Active)" : ""}` }))}
          selectedOption={props.activeDeviceId || props.devices.find((d) => d.is_active)?.id || props.devices[0]?.id}
          onChange={props.onTransfer}
        />
      </PanelSectionRow>
    )}
    <QamOverlayControls settings={props.settings} setSettings={props.setSettings} />
  </>
);

const QamSecondaryControls: FC<QamSecondaryControlsProps> = (props) => {
  const { t } = useTranslation();
  const travelRow = (
    <PanelSectionRow>
      <ToggleField
        label={t("settings.travelMode")}
        description="Filter library to locally downloaded content"
        checked={props.travelModeEnabled}
        onChange={props.onTravelModeChange}
      />
    </PanelSectionRow>
  );
  const openRow = (
    <PanelSectionRow>
      <ButtonItem layout="below" onClick={openExpandedView}>Open Deckify (Full Screen)</ButtonItem>
    </PanelSectionRow>
  );

  if (!props.hasTrack) {
    return (
      <>
        <QamIdleSecondaryControls props={props} travelRow={travelRow} openRow={openRow} />
      </>
    );
  }

  return (
    <>
      <QamVolumeRow
        volume={props.volume}
        isDucked={props.isDucked}
        hasGameOverride={props.hasGameOverride}
        effectiveVolume={props.effectiveVolume}
        onVolumeChange={props.onVolumeChange}
      />
      <QamBindGameRow activeGameAppId={props.activeGameAppId} onQuickBind={props.onQuickBind} />
      {travelRow}
      <PanelSectionRow>
        <ButtonItem layout="below" onClick={props.onToggleControlsExpanded}>
          <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12, fontWeight: 700 }}>
            {props.controlsExpanded ? <FaChevronDown size={11} /> : <FaChevronRight size={11} />}
            <span>Controls &amp; Settings</span>
          </span>
        </ButtonItem>
      </PanelSectionRow>
      {props.controlsExpanded && (
        <>
          <QamDeviceAndEngineRows
            devices={props.devices}
            activeDeviceId={props.activeDeviceId}
            onTransfer={props.onTransfer}
            activeBackend={props.activeBackend}
            running={props.running}
            toggling={props.toggling}
            audioStreamInfo={props.audioStreamInfo}
            onToggleEngine={props.onToggleEngine}
          />
          <QamTvLayoutOverride currentOverride={props.currentTvOverride} onSelect={props.onSelectTvOverride} />
          <QamOverlayControls settings={props.settings} setSettings={props.setSettings} />
          {openRow}
        </>
      )}
    </>
  );
};

function useQamState() {
  const [running, setRunning] = useState<boolean>(false);
  const [toggling, setToggling] = useState<boolean>(false);
  const [error, setError] = useState<string | null>(null);
  const [audioStreamInfo, setAudioStreamInfo] = useState<AudioStreamInfo | null>(null);
  const [trackMeta, setTrackMeta] = useState<TrackMeta | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [serverPositionMs, setServerPositionMs] = useState<number>(0);
  const [durationMs, setDurationMs] = useState<number>(0);
  const [volume, setVolume] = useState<number>(50);
  const [devices, setDevices] = useState<SpotifyDevice[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const [shuffleState, setShuffleState] = useState<boolean>(false);
  const [repeatState, setRepeatState] = useState<"off" | "context" | "track">("off");
  const [isLiked, setIsLiked] = useState<boolean>(false);
  const [authenticated, setAuthenticated] = useState<boolean>(false);
  const [needsReauth, setNeedsReauth] = useState<boolean>(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [pendingClientId, setPendingClientId] = useState<PendingClientIdInfo | null>(null);
  const pendingClientIdConfirmedRef = useRef<boolean>(false);
  const [isDucked, setIsDucked] = useState<boolean>(false);
  const [effectiveVolume, setEffectiveVolume] = useState<number | null>(null);
  const [hasGameOverride, setHasGameOverride] = useState<boolean>(false);
  const [activeGameAppId, setActiveGameAppId] = useState<number | null>(runtimeState.currentRunningAppId);
  const [contextUri, setContextUri] = useState<string | null>(null);
  const [optimisticContextUri, setOptimisticContextUri] = useState<string | null>(null);
  const [controlsExpanded, setControlsExpanded] = useState<boolean>(false);
  const [settings, setSettings] = useState<EngineSettings>({
    audio_backend: "librespot",
    audio_quality: "320",
    bitrate: 320,
    normalisation: true,
    gapless: true,
    autoplay: true,
  });
  const [resilienceStatus, setResilienceStatus] = useState<ResilienceStatusInfo | null>(null);
  const [ecoStatus, setEcoStatus] = useState<EcoStatusInfo | null>(null);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1.0);
  const [travelModeEnabled, setTravelModeEnabled] = useState<boolean>(false);
  const [outboxPendingCount, setOutboxPendingCount] = useState<number>(0);
  const [outboxFailedCount, setOutboxFailedCount] = useState<number>(0);
  const [outboxBusy, setOutboxBusy] = useState<boolean>(false);
  const [fsmState, setFsmState] = useState<FsmState>("idle");
  const [fsmReason, setFsmReason] = useState<string | null>(null);
  const [deviceScope, setDeviceScope] = useState<"local" | "remote">("local");
  const [remoteDeviceName, setRemoteDeviceName] = useState<string | null>(null);
  const [localDeviceName, setLocalDeviceName] = useState<string>("Deckify");
  const [switchingToDeck, setSwitchingToDeck] = useState<boolean>(false);
  return {
    running, setRunning, toggling, setToggling, error, setError,
    audioStreamInfo, setAudioStreamInfo, trackMeta, setTrackMeta,
    isPlaying, setIsPlaying, serverPositionMs, setServerPositionMs,
    durationMs, setDurationMs, volume, setVolume, devices, setDevices,
    activeDeviceId, setActiveDeviceId, shuffleState, setShuffleState,
    repeatState, setRepeatState, isLiked, setIsLiked, authenticated, setAuthenticated,
    needsReauth, setNeedsReauth, qrUrl, setQrUrl, pendingClientId, setPendingClientId,
    pendingClientIdConfirmedRef, isDucked, setIsDucked,
    effectiveVolume, setEffectiveVolume, hasGameOverride, setHasGameOverride,
    activeGameAppId, setActiveGameAppId, contextUri, setContextUri,
    optimisticContextUri, setOptimisticContextUri, controlsExpanded, setControlsExpanded,
    settings, setSettings, resilienceStatus, setResilienceStatus,
    ecoStatus, setEcoStatus, playbackSpeed, setPlaybackSpeed,
    travelModeEnabled, setTravelModeEnabled, outboxPendingCount, setOutboxPendingCount,
    outboxFailedCount, setOutboxFailedCount, outboxBusy, setOutboxBusy,
    fsmState, setFsmState, fsmReason, setFsmReason, deviceScope, setDeviceScope,
    remoteDeviceName, setRemoteDeviceName, localDeviceName, setLocalDeviceName,
    switchingToDeck, setSwitchingToDeck,
  };
}

type QamState = ReturnType<typeof useQamState>;

function useQamRefreshers(s: QamState) {
  const lastStatusRef = useRef<StatusResponse | null>(null);
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);
  const sRef = useRef(s);
  sRef.current = s;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  const refreshStatus = useCallback(async () => {
    if (inFlightRef.current || !mountedRef.current) return;
    inFlightRef.current = true;
    const st = sRef.current;
    try {
      const status = await backendGetStatus();
      if (!mountedRef.current) return;
      if (!status || !shouldAcceptSeq(lastStatusRef.current, status.seq, status.boot_id)) return;
      lastStatusRef.current = status;
      applyStatusSnapshot(status, st);
      const auth = await backendGetAuthStatus().catch(() => null);
      if (!mountedRef.current) return;
      if (auth) {
        st.setAuthenticated(auth.authenticated);
        st.setNeedsReauth(auth.needs_reauth);
        if (auth.authenticated && !auth.needs_reauth && st.qrUrl) {
          st.setQrUrl(null);
          st.setPendingClientId(null);
        }
      }
      // Gap-fix 47-02: lightweight pending check, only while the QR login
      // is open and only on this existing refresh interval.
      if (st.qrUrl && (!auth || !auth.authenticated || auth.needs_reauth)) {
        const pending = await backendGetPendingClientId().catch(() => null);
        if (!mountedRef.current) return;
        if (pending?.pending) {
          st.setPendingClientId({
            maskedClientId: pending.masked_client_id ?? "",
            expiresInSeconds: pending.expires_in_seconds ?? 0,
          });
        } else if (pending) {
          if (st.pendingClientId && !st.pendingClientIdConfirmedRef.current) {
            // Expired (or rejected elsewhere): the QR nonce is dead.
            st.setQrUrl(null);
          }
          st.setPendingClientId(null);
        }
      }
    } catch (err: unknown) {
      console.debug("[Deckify QAM] refreshStatus failed", err);
    } finally {
      inFlightRef.current = false;
    }
  }, []);

  const refreshDevices = useCallback(async () => {
    const st = sRef.current;
    try {
      const res = await backendGetDevices();
      if (res.ok && res.devices) {
        st.setDevices(res.devices);
        const resLocalName = (res as { local_device_name?: string }).local_device_name;
        if (typeof resLocalName === "string" && resLocalName.trim()) st.setLocalDeviceName(resLocalName.trim());
        const act = res.devices.find((d) => d.is_active);
        if (act) st.setActiveDeviceId(act.id);
      }
    } catch (err: unknown) {
      console.debug("[Deckify QAM] refreshDevices failed", err);
    }
  }, []);

  const refreshOutboxState = useCallback(async () => {
    const st = sRef.current;
    try {
      const res = await backendGetOfflineOutboxState();
      if (res && typeof res === "object") {
        st.setOutboxPendingCount(Number(res.pending_count ?? 0));
        st.setOutboxFailedCount(Number(res.failed_count ?? 0));
      }
    } catch (err: unknown) {
      console.debug("[Deckify QAM] refreshOutboxState failed", err);
    }
  }, []);

  useEffect(() => {
    refreshStatus();
    refreshDevices();
    refreshOutboxState();
    const interval = setInterval(() => {
      if (typeof document !== "undefined" && document.hidden) return;
      if (sRef.current.ecoStatus?.engine_sleeping) return;
      void refreshStatus();
    }, 3000);
    return () => clearInterval(interval);
  }, [refreshStatus, refreshDevices, refreshOutboxState]);

  return { refreshStatus, refreshDevices, refreshOutboxState };
}

function useQamTransportActions(
  s: QamState,
  refreshStatus: () => Promise<void>,
  showActionError: (msg?: string | null) => void,
) {
  const refreshStatusRef = useRef(refreshStatus);
  refreshStatusRef.current = refreshStatus;
  const volumeCoalescerRef = useRef(
    createTrailingCoalescer<number>(220, async (val) => {
      try {
        const res = await backendSetVolume(val);
        if (res && res.ok === false) showActionError(res.error);
      } catch (err: unknown) {
        showActionError(getErrorMessage(err));
      }
    }),
  );
  const trackStepAccumulatorRef = useRef(
    createStepAccumulator(150, async (netSteps) => {
      const action = netSteps > 0 ? "next" : "previous";
      const count = Math.min(Math.abs(netSteps), 10);
      try {
        for (let i = 0; i < count; i++) {
          const res = await backendControlPlayback(action, "");
          if (res && res.ok === false) {
            showActionError(res.error);
            break;
          }
        }
      } catch (err: unknown) {
        showActionError(getErrorMessage(err));
      }
      void refreshStatusRef.current();
    }),
  );
  useEffect(() => {
    const vol = volumeCoalescerRef.current;
    const step = trackStepAccumulatorRef.current;
    return () => { vol.cancel(); step.cancel(); };
  }, []);

  const handlePlayPause = async () => {
    try {
      const res = await backendControlPlayback(s.isPlaying ? "pause" : "play", "");
      if (res && res.ok === false) showActionError(res.error);
    } catch (err: unknown) {
      showActionError(getErrorMessage(err));
    }
    refreshStatus();
  };
  const handleToggleShuffle = async () => {
    const prev = s.shuffleState;
    const next = !prev;
    s.setShuffleState(next);
    try {
      const res = await backendSetShuffle(next, "");
      if (res && res.ok === false) {
        s.setShuffleState(prev);
        showActionError(res.error);
      }
    } catch (err: unknown) {
      s.setShuffleState(prev);
      showActionError(getErrorMessage(err));
    }
  };
  const handleCycleRepeat = async () => {
    const order: ("off" | "context" | "track")[] = ["off", "context", "track"];
    const prev = s.repeatState;
    const next = order[(order.indexOf(prev) + 1) % order.length];
    s.setRepeatState(next);
    try {
      const res = await backendSetRepeat(next, "");
      if (res && res.ok === false) {
        s.setRepeatState(prev);
        showActionError(res.error);
      }
    } catch (err: unknown) {
      s.setRepeatState(prev);
      showActionError(getErrorMessage(err));
    }
  };
  const handleToggleLike = async () => {
    const tid = s.trackMeta?.track_id || s.trackMeta?.id;
    if (!tid) return;
    const prev = s.isLiked;
    s.setIsLiked(!prev);
    try {
      const res = await backendToggleLike(tid, null);
      if (res?.ok) {
        const next = Boolean(res.is_liked);
        s.setIsLiked(next);
        runtimeState.cachedIsLiked = next;
      } else {
        s.setIsLiked(prev);
        showActionError(res?.error);
      }
    } catch (err: unknown) {
      s.setIsLiked(prev);
      showActionError(getErrorMessage(err));
    }
  };
  const handleVolumeChange = (val: number) => {
    s.setVolume(val);
    runtimeState.cachedVolume = val;
    volumeCoalescerRef.current.trigger(val);
  };
  return {
    trackStepAccumulatorRef,
    handlePlayPause,
    handleToggleShuffle,
    handleCycleRepeat,
    handleToggleLike,
    handleVolumeChange,
  };
}

function useQamEngineActions(
  s: QamState,
  refreshStatus: () => Promise<void>,
  refreshDevices: () => Promise<void>,
  showActionError: (msg?: string | null) => void,
) {
  const handleWakeAndPlay = async () => {
    try {
      const res = await backendControlPlayback("play", "");
      if (res?.ok === false) {
        toaster.toast({ title: "Deckify", body: "Could not wake playback engine — open Settings to check engine status.", duration: 3500 });
      } else {
        s.setEcoStatus((prev) => (prev ? { ...prev, engine_sleeping: false } : prev));
        await refreshStatus();
      }
    } catch {
      toaster.toast({ title: "Deckify", body: "Could not wake playback engine — open Settings to check engine status.", duration: 3500 });
    }
  };
  const handleToggleEngine = async (enable: boolean) => {
    s.setToggling(true);
    s.setError(null);
    try {
      if (enable) {
        const res = await backendStart();
        if (!res.ok) throw new Error(res.error || "Failed to start audio engine");
      } else {
        const res = await backendStop();
        if (res && res.ok === false) {
          throw new Error(res.error || "Failed to stop audio engine");
        }
      }
      await refreshStatus();
    } catch (err: unknown) {
      s.setError(getErrorMessage(err));
    } finally { s.setToggling(false); }
  };
  const handleSwitchToDeck = async () => {
    if (s.switchingToDeck) return;
    s.setSwitchingToDeck(true);
    try {
      let candidateDevices = s.devices;
      let targetName = s.localDeviceName || s.settings.device_name || "Deckify";
      if (!candidateDevices.length) {
        const devRes = await backendGetDevices();
        if (devRes.ok && devRes.devices) { candidateDevices = devRes.devices; s.setDevices(devRes.devices); }
        const devLocalName = (devRes as { local_device_name?: string }).local_device_name;
        if (typeof devLocalName === "string" && devLocalName.trim()) { targetName = devLocalName.trim(); s.setLocalDeviceName(targetName); }
      }
      const localDevice = findLocalDeckDevice(candidateDevices, targetName);
      if (!localDevice?.id) { showActionError("Local Deck device is not available"); return; }
      const res = await backendTransferPlayback(localDevice.id);
      if (res && res.ok === false) { showActionError(res.error); return; }
      s.setActiveDeviceId(localDevice.id);
      await refreshStatus();
      await refreshDevices();
    } catch (err: unknown) { showActionError(getErrorMessage(err)); }
    finally { s.setSwitchingToDeck(false); }
  };
  const handleTransfer = async (option: { data: string; label: string }) => {
    s.setActiveDeviceId(option.data);
    await backendTransferPlayback(option.data);
    refreshDevices();
  };
  return { handleWakeAndPlay, handleToggleEngine, handleSwitchToDeck, handleTransfer };
}

function useQamOutboxActions(s: QamState, refreshOutboxState: () => Promise<void>) {
  const handleSyncOutboxNow = async () => {
    if (s.outboxBusy) return;
    s.setOutboxBusy(true);
    try {
      const res = await backendReplayOfflineMutations();
      await refreshOutboxState();
      if (res?.ok) toaster.toast({ title: "Deckify", body: `Synced ${res.replayed ?? 0} change(s)`, duration: 3000 });
      else if (res?.error) toaster.toast({ title: "Deckify", body: res.error, duration: 3500 });
    } catch { toaster.toast({ title: "Deckify", body: "Offline sync failed", duration: 3000 }); }
    finally { s.setOutboxBusy(false); }
  };
  const handleClearOutbox = async () => {
    if (s.outboxBusy) return;
    s.setOutboxBusy(true);
    try { await backendClearOfflineOutbox(null); await refreshOutboxState(); }
    catch { toaster.toast({ title: "Deckify", body: "Failed to clear offline queue", duration: 3000 }); }
    finally { s.setOutboxBusy(false); }
  };
  return { handleSyncOutboxNow, handleClearOutbox };
}

function useQamOutboxAndSettingsActions(
  s: QamState,
  refreshStatus: () => Promise<void>,
  refreshOutboxState: () => Promise<void>,
) {
  const { handleSyncOutboxNow, handleClearOutbox } = useQamOutboxActions(s, refreshOutboxState);
  const handleRestoreBookmark = async () => {
    try {
      const res = await backendRestoreBookmark();
      if (res?.ok) {
        s.setResilienceStatus((prev) => (prev ? { ...prev, held_bookmark: null, held_reason: null } : prev));
        await refreshStatus();
      } else if (res?.error) toaster.toast({ title: "Deckify", body: res.error, duration: 3000 });
    } catch { toaster.toast({ title: "Deckify", body: "Failed to restore bookmark", duration: 3000 }); }
  };
  const handleQuickBind = async () => {
    if (!s.activeGameAppId) return;
    try {
      const mainApp = Router?.MainRunningApp;
      const runningAppName =
        Number(mainApp?.appid) === s.activeGameAppId && typeof mainApp?.display_name === "string"
          ? mainApp.display_name.trim()
          : "";
      const res = await backendBindCurrentMusicToGame(s.activeGameAppId, runningAppName);
      toaster.toast({ title: "Deckify", body: res?.ok ? "Music bound to current game!" : res?.error || "Failed to bind music to game", duration: 3000 });
    } catch { toaster.toast({ title: "Deckify", body: "Failed to bind music to game", duration: 3000 }); }
  };
  const handleQuickPlayPinned = async (pill: PinnedPlaylistItem) => {
    s.setOptimisticContextUri(pill.uri);
    try {
      const res = await backendQuickPlayPinned(pill.uri, pill.type);
      if (!res?.ok) {
        s.setOptimisticContextUri(null);
        toaster.toast({ title: "Deckify", body: res?.error || "Failed to start pinned playlist — check Spotify connection or engine", duration: 3000 });
      } else {
        s.setContextUri(pill.uri);
        runtimeState.cachedContextUri = pill.uri;
        s.setOptimisticContextUri(null);
        refreshStatus();
      }
    } catch {
      s.setOptimisticContextUri(null);
      toaster.toast({ title: "Deckify", body: "Failed to start pinned playlist — check Spotify connection or engine", duration: 3000 });
    }
  };
  const handleCycleSpeed = async () => {
    const next = getNextCycleSpeed(s.playbackSpeed);
    try {
      const res = await backendSetPlaybackSpeed(next);
      if (res?.ok) s.setPlaybackSpeed(res.speed ?? next);
      else if (res?.unsupported_backend) toaster.toast({ title: "Deckify", body: "Playback speed requires the Official Spotify Client engine.", duration: 3000 });
      else toaster.toast({ title: "Deckify", body: res?.error || "Failed to change playback speed — please try again.", duration: 3000 });
    } catch { toaster.toast({ title: "Deckify", body: "Failed to change playback speed — please try again.", duration: 3000 }); }
  };
  const handleStartLogin = async () => {
    try {
      const res = await backendStartOAuth("qr");
      if (res.ok && res.landing_url && isSafeQrLandingUrl(res.landing_url)) {
        s.pendingClientIdConfirmedRef.current = false;
        s.setPendingClientId(null);
        s.setQrUrl(res.landing_url);
      } else if (res.ok && res.landing_url) {
        console.warn("[Deckify QAM] rejected unsafe OAuth landing_url");
        toaster.toast({ title: "Deckify", body: "Invalid login URL received from backend.", duration: 3500 });
      }
    } catch (err: unknown) { console.debug("[Deckify QAM] startOAuth failed", err); }
  };
  const handleConfirmPendingClientId = async () => {
    try {
      const res = await backendConfirmPendingClientId();
      if (res.ok) {
        // Keep the QR/session: the phone still taps Continue to log in.
        s.pendingClientIdConfirmedRef.current = true;
        s.setPendingClientId(null);
        toaster.toast({ title: "Deckify", body: "Client ID saved. Tap Continue on your phone to log in.", duration: 4000 });
      } else {
        s.setPendingClientId(null);
        toaster.toast({ title: "Deckify", body: "Client ID could not be saved. Start the login again.", duration: 4000 });
      }
    } catch (err: unknown) { console.debug("[Deckify QAM] confirmPendingClientId failed", err); }
  };
  const handleRejectPendingClientId = async () => {
    try {
      await backendRejectPendingClientId();
    } catch (err: unknown) { console.debug("[Deckify QAM] rejectPendingClientId failed", err); }
    s.setPendingClientId(null);
    s.setQrUrl(null);
  };
  const handleTravelModeChange = async (val: boolean) => {
    s.setTravelModeEnabled(val);
    try { const res = await backendSetTravelMode(val, true); if (!res?.ok) s.setTravelModeEnabled((prev) => !prev); }
    catch { s.setTravelModeEnabled((prev) => !prev); }
  };
  const handleSelectTvOverride = async (optId: TvLayoutOverride) => {
    s.setSettings((prev) => ({ ...prev, tv_layout_override: optId }));
    await backendSetSetting("overlay.tv_layout_override", optId);
  };
  const handleToggleTvMiniHud = async () => {
    const current = s.settings.tv_mini_hud_mode ?? "auto";
    const next: "auto" | "on" | "off" = current === "on" ? "off" : "on";
    s.setSettings((prev) => ({ ...prev, tv_mini_hud_mode: next }));
    await backendSetSetting("tv_mini_hud_mode", next);
  };
  const handleEnterPocketMode = () => {
    if (typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("deckify:pocket_mode_toggle"));
    }
  };
  return {
    handleRestoreBookmark, handleQuickBind, handleQuickPlayPinned, handleCycleSpeed,
    handleStartLogin, handleConfirmPendingClientId, handleRejectPendingClientId, handleSyncOutboxNow, handleClearOutbox, handleTravelModeChange, handleSelectTvOverride,
    handleToggleTvMiniHud, handleEnterPocketMode,
  };
}

interface RenderQamSectionsArgs {
  s: QamState;
  ecoSleepVisible: boolean;
  featureStatuses: FeatureStatus[];
  refreshStatus: () => Promise<void>;
  handleProfileSwitched: () => void;
  transport: ReturnType<typeof useQamTransportActions>;
  engine: ReturnType<typeof useQamEngineActions>;
  actions: ReturnType<typeof useQamOutboxAndSettingsActions>;
  t: ReturnType<typeof useTranslation>["t"];
}

interface QamProfileEntry {
  profile_id: string;
  spotify_user_id?: string | null;
  display_name?: string | null;
  nickname?: string | null;
}

function readActiveSteamId64(): string | null {
  try {
    const win = window as unknown as {
      SteamClient?: { User?: { CurrentUser?: { strSteamID?: string } } };
      App?: { GetCurrentUser?: () => { strSteamID?: string; steamid?: string } };
    };
    const fromClient = win?.SteamClient?.User?.CurrentUser?.strSteamID;
    if (typeof fromClient === "string" && /^\d{17}$/.test(fromClient)) return fromClient;
    const fromApp = win?.App?.GetCurrentUser?.();
    const candidate = fromApp?.strSteamID || fromApp?.steamid;
    if (typeof candidate === "string" && /^\d{17}$/.test(candidate)) return candidate;
  } catch {
    // defensive: ignore missing Steam client globals
  }
  return null;
}

function getQamProfileLabel(p: QamProfileEntry): string {
  return (p.nickname || p.display_name || p.spotify_user_id || p.profile_id || "").trim();
}

const QamProfileSwitcher: FC<{ onSwitched: () => void }> = ({ onSwitched }) => {
  const { t } = useTranslation();
  const [profiles, setProfiles] = useState<QamProfileEntry[]>([]);
  const [activeProfileId, setActiveProfileId] = useState<string>("");
  const [isSwitching, setIsSwitching] = useState(false);

  const loadProfiles = useCallback(async () => {
    try {
      const res = await rpcClient.getProfiles();
      if (res?.ok !== false && Array.isArray(res?.profiles)) {
        setProfiles(res.profiles as QamProfileEntry[]);
        setActiveProfileId(typeof res.active_profile_id === "string" ? res.active_profile_id : "");
      }
    } catch {
      // ignore on older backends
    }
  }, []);

  useEffect(() => {
    void loadProfiles();
    const steamId = readActiveSteamId64();
    if (steamId) {
      rpcClient
        .notifyActiveSteamUser(steamId)
        .then((res) => {
          if (res?.switched) {
            const name = String(res.profile_name || res.display_name || res.active_profile_id || "");
            toaster.toast({
              title: "Deckify",
              body: t("accounts.switchedToast", { name }),
              duration: 3000,
            });
            void loadProfiles();
            onSwitched();
          }
        })
        .catch(() => {
          // ignore auto-switch errors
        });
    }
    const unsub = addEventListener<[Record<string, unknown>]>("profiles_changed", (payload) => {
      if (payload && Array.isArray(payload.profiles)) {
        setProfiles(payload.profiles as QamProfileEntry[]);
      }
      if (payload && typeof payload.active_profile_id === "string") {
        setActiveProfileId(payload.active_profile_id);
      }
    });
    return () => {
      removeEventListener("profiles_changed", unsub);
    };
  }, [loadProfiles, onSwitched, t]);

  if (profiles.length === 0) return null;

  if (profiles.length === 1) {
    return (
      <PanelSectionRow>
        <DialogButton
          data-testid="qam-add-account-btn"
          onClick={() => void rpcClient.startOAuth("qr", "add_account")}
          style={{ width: "100%", minHeight: 36, fontSize: 12, fontWeight: 600 }}
        >
          {t("accounts.addAccount")}
        </DialogButton>
      </PanelSectionRow>
    );
  }

  const options = [
    ...profiles.map((p) => {
      const label = getQamProfileLabel(p);
      const suffix = p.profile_id === activeProfileId ? ` (${t("accounts.activeBadge")})` : "";
      return { data: p.profile_id, label: `${label}${suffix}` };
    }),
    { data: "__add_account__", label: t("accounts.addAccount") },
  ];

  return (
    <PanelSectionRow>
      <DropdownItem
        data-testid="qam-profile-dropdown"
        label={isSwitching ? t("accounts.switching") : t("accounts.qamSwitchLabel")}
        disabled={isSwitching}
        rgOptions={options}
        selectedOption={activeProfileId}
        onChange={async (opt) => {
          const targetId = String(opt.data ?? "");
          if (targetId === "__add_account__") {
            await rpcClient.startOAuth("qr", "add_account");
            return;
          }
          if (!targetId || targetId === activeProfileId) return;
          setIsSwitching(true);
          try {
            const res = await rpcClient.switchProfile(targetId);
            if (res?.ok === false) {
              toaster.toast({ title: "Deckify", body: t("accounts.switchFailedToast"), duration: 3000 });
              return;
            }
            const targetProfile = profiles.find((p) => p.profile_id === targetId);
            const name = targetProfile ? getQamProfileLabel(targetProfile) : targetId;
            setActiveProfileId(targetId);
            toaster.toast({ title: "Deckify", body: t("accounts.switchedToast", { name }), duration: 3000 });
            onSwitched();
          } catch {
            toaster.toast({ title: "Deckify", body: t("accounts.switchFailedToast"), duration: 3000 });
          } finally {
            setIsSwitching(false);
          }
        }}
      />
    </PanelSectionRow>
  );
};

function renderQamSections({
  s, ecoSleepVisible, featureStatuses, refreshStatus, handleProfileSwitched, transport, engine, actions, t,
}: RenderQamSectionsArgs) {
  const currentTvOverride: TvLayoutOverride =
    s.settings.tv_layout_override === "tv" || s.settings.tv_layout_override === "handheld"
      ? s.settings.tv_layout_override
      : "auto";
  const hasQuarantinedFeature = featureStatuses.some((f) => Boolean(f.quarantined));
  return (
    <PanelSection title="Deckify">
      <QamProfileSwitcher onSwitched={handleProfileSwitched} />
      <QamStatusBanner
        fsmState={s.fsmState} fsmReason={s.fsmReason} deviceScope={s.deviceScope}
        remoteDeviceName={s.remoteDeviceName} activeBackend={s.settings.audio_backend || "librespot"}
        switchingToDeck={s.switchingToDeck} error={s.error}
        onRefreshStatus={() => void refreshStatus()}
        onStartEngine={() => void engine.handleToggleEngine(true)}
        onSwitchToDeck={() => void engine.handleSwitchToDeck()}
      />
      {hasQuarantinedFeature && (
        <PanelSectionRow>
          <div
            data-testid="qam-quarantine-banner"
            style={{
              ...QAM_CARD_STYLE,
              background: "rgba(255, 193, 7, 0.12)",
              border: "1px solid rgba(255, 193, 7, 0.35)",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            <div style={{ fontSize: 12, fontWeight: 600, color: "#FFD54F", lineHeight: 1.35 }}>
              {t("safeMode.qamQuarantineBanner")}
            </div>
            <DialogButton
              data-testid="qam-quarantine-action-btn"
              onClick={() => openExpandedView()}
              style={{
                minHeight: 32,
                padding: "4px 10px",
                fontSize: 11,
                fontWeight: 700,
                borderRadius: 6,
                border: "1px solid rgba(255, 193, 7, 0.45)",
                background: "rgba(255, 193, 7, 0.16)",
                color: "#FFD54F",
              }}
            >
              {t("safeMode.qamQuarantineAction")}
            </DialogButton>
          </div>
        </PanelSectionRow>
      )}
      <QamAuthAndAlerts
        authenticated={s.authenticated} needsReauth={s.needsReauth} qrUrl={s.qrUrl}
        onStartLogin={actions.handleStartLogin}
        pendingClientId={s.pendingClientId}
        onConfirmPendingClientId={() => void actions.handleConfirmPendingClientId()}
        onRejectPendingClientId={() => void actions.handleRejectPendingClientId()}
        resilienceStatus={s.resilienceStatus}
        resiliencePromptHeldEnabled={s.settings.resilience_prompt_held_enabled !== false}
        onRestoreBookmark={actions.handleRestoreBookmark} ecoSleepVisible={ecoSleepVisible}
        onWakeAndPlay={engine.handleWakeAndPlay}
      />
      <QamOfflineOutboxCard
        pendingCount={s.outboxPendingCount} failedCount={s.outboxFailedCount} busy={s.outboxBusy}
        onSync={() => void actions.handleSyncOutboxNow()} onClear={() => void actions.handleClearOutbox()}
      />
      <QamMiniPlayer
        trackMeta={s.trackMeta} isPlaying={s.isPlaying} serverPositionMs={s.serverPositionMs} durationMs={s.durationMs}
        isPodcast={isSpokenContent(s.trackMeta)} playbackSpeed={s.playbackSpeed} shuffleState={s.shuffleState}
        repeatState={s.repeatState} isLiked={s.isLiked}
        onSeekCommit={async (targetMs) => {
          try { await backendSeekPlayback(targetMs, ""); }
          catch (err: unknown) { console.debug("[Deckify QAM] seek failed", err); }
        }}
        onCycleSpeed={actions.handleCycleSpeed} onToggleShuffle={transport.handleToggleShuffle}
        onPrev={() => transport.trackStepAccumulatorRef.current.step(-1)} onPlayPause={transport.handlePlayPause}
        onNext={() => transport.trackStepAccumulatorRef.current.step(1)}
        onCycleRepeat={transport.handleCycleRepeat} onToggleLike={transport.handleToggleLike}
      />
      {s.authenticated && !s.needsReauth && !s.trackMeta?.name && (
        <PanelSectionRow>
          <div style={QAM_CARD_STYLE}>
            <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.25, marginBottom: 2 }}>Playback Idle</div>
            <div style={{ fontSize: 12, fontWeight: 400, lineHeight: 1.4, opacity: 0.75 }}>
              Start playing on Spotify or pick a pinned playlist below to begin.
            </div>
          </div>
        </PanelSectionRow>
      )}
      <QamPinnedStrip
        pinnedPlaylists={s.settings.pinned_playlists || []}
        activeContextUri={s.optimisticContextUri ?? s.contextUri}
        onQuickPlayPinned={actions.handleQuickPlayPinned}
      />
      <PanelSectionRow>
        <Focusable
          data-testid="qam-eco44-quick-actions"
          flow-children="horizontal"
          style={{ display: "flex", gap: 6, width: "100%" }}
        >
          <DialogButton
            data-testid="qam-tv-mini-hud-toggle"
            onClick={() => void actions.handleToggleTvMiniHud()}
            style={{
              flex: 1,
              minWidth: "auto",
              minHeight: 34,
              padding: "4px 8px",
              fontSize: 11,
              fontWeight: 600,
              borderRadius: 8,
              border:
                (s.settings.tv_mini_hud_mode ?? "auto") === "on"
                  ? "1px solid var(--deckify-accent, #1DB954)"
                  : "1px solid rgba(255,255,255,0.12)",
              background:
                (s.settings.tv_mini_hud_mode ?? "auto") === "on"
                  ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.22)"
                  : "rgba(255,255,255,0.06)",
              color:
                (s.settings.tv_mini_hud_mode ?? "auto") === "on"
                  ? "var(--deckify-accent, #1DB954)"
                  : "#fff",
            }}
          >
            {t("tvMiniHud.toggleLabel")}
          </DialogButton>
          <DialogButton
            data-testid="qam-pocket-mode-btn"
            onClick={actions.handleEnterPocketMode}
            style={{
              flex: 1,
              minWidth: "auto",
              minHeight: 34,
              padding: "4px 8px",
              fontSize: 11,
              fontWeight: 600,
              borderRadius: 8,
              border: "1px solid rgba(255,255,255,0.12)",
              background: "rgba(255,255,255,0.06)",
              color: "#fff",
            }}
          >
            {t("pocketMode.title")}
          </DialogButton>
        </Focusable>
      </PanelSectionRow>
      <DeckifyErrorBoundary mode="card" label={t("qam.quickActions")} tryAgainLabel={t("common.tryAgain")} errorMessage={t("common.errorLoadSection")}>
        <>
          <QamSecondaryControls
            hasTrack={Boolean(s.trackMeta?.name)} volume={s.volume} isDucked={s.isDucked}
            hasGameOverride={s.hasGameOverride} effectiveVolume={s.effectiveVolume}
            onVolumeChange={transport.handleVolumeChange} activeGameAppId={s.activeGameAppId}
            onQuickBind={actions.handleQuickBind} travelModeEnabled={s.travelModeEnabled}
            onTravelModeChange={actions.handleTravelModeChange} controlsExpanded={s.controlsExpanded}
            onToggleControlsExpanded={() => s.setControlsExpanded((prev) => !prev)}
            devices={s.devices} activeDeviceId={s.activeDeviceId} onTransfer={engine.handleTransfer}
            currentTvOverride={currentTvOverride} onSelectTvOverride={actions.handleSelectTvOverride}
            settings={s.settings} setSettings={s.setSettings}
            activeBackend={s.settings.audio_backend || "librespot"} running={s.running}
            toggling={s.toggling} audioStreamInfo={s.audioStreamInfo} onToggleEngine={engine.handleToggleEngine}
          />
        </>
      </DeckifyErrorBoundary>
    </PanelSection>
  );
}

export const QuickAccessMenu: FC = () => {
  const s = useQamState();
  const { featureStatuses } = useFeatureStatuses();
  const dockToastEnabledRef = useRef<boolean | undefined>(s.settings.dock_toast_enabled);
  dockToastEnabledRef.current = s.settings.dock_toast_enabled;
  const resilienceToastEnabledRef = useRef<boolean | undefined>(s.settings.resilience_toast_enabled);
  resilienceToastEnabledRef.current = s.settings.resilience_toast_enabled;
  const { refreshStatus, refreshDevices, refreshOutboxState } = useQamRefreshers(s);
  const handleProfileSwitched = useCallback(() => {
    void refreshStatus();
  }, [refreshStatus]);
  useQamEventSubscriptions({ ...s, dockToastEnabledRef, resilienceToastEnabledRef });

  const showActionError = useCallback((message?: string | null) => {
    toaster.toast({ title: "Deckify", body: `Action failed: ${message || "Request failed"}. Try again in a moment.`, duration: 3000 });
  }, []);
  const transport = useQamTransportActions(s, refreshStatus, showActionError);
  const engine = useQamEngineActions(s, refreshStatus, refreshDevices, showActionError);
  const actions = useQamOutboxAndSettingsActions(s, refreshStatus, refreshOutboxState);
  const { accent, animationsSuspended } = useAccentTheme();
  const qamRootRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => registerThemeDocument(qamRootRef.current?.ownerDocument), []);
  useEffect(() => {
    runtimeState.qamOpen = true;
    return () => {
      runtimeState.qamOpen = false;
    };
  }, []);
  const { t } = useTranslation();

  return (
    <div ref={qamRootRef} data-deckify-qam-root="true" style={{ display: "contents", ...getSemanticThemeVars(), ...getThemeCssVars(accent, animationsSuspended) }}>
      <DeckifyErrorBoundary mode="card" label="Deckify" tryAgainLabel={t("common.tryAgain")} errorMessage={t("common.errorLoadSection")}>
        {renderQamSections({
          s,
          ecoSleepVisible: Boolean(isFeatureActive(featureStatuses, "eco") && s.ecoStatus?.engine_sleeping),
          featureStatuses,
          refreshStatus,
          handleProfileSwitched,
          transport,
          engine,
          actions,
          t,
        })}
      </DeckifyErrorBoundary>
    </div>
  );
};
