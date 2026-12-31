import { useEffect, useState, useRef, FC } from "react";
import { PanelSectionRow, ToggleField, Field, DropdownItem, ButtonItem, Focusable, DialogButton } from "@decky/ui";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { FaPlay, FaMoon } from "react-icons/fa";
import { QRCodeSVG } from "qrcode.react";
import { PlaybackStatusPill, isDegradedFsmState } from "../../shared/components/PlaybackStatusPill";
import { useTranslation } from "../../i18n";
import { SETTINGS_META } from "../../contracts/settingsMeta";
import { activeGameListeners, applyThemeBusSync, backendGetDuckingState, backendSetSetting, runtimeState } from "../../core/pluginRuntime";
import { type EcoStatusInfo, type EngineSettings, type FsmState, type ResilienceStatusInfo, type TrackMeta, type TvLayoutOverride } from "../../contracts/types";

import {
  type DockAudioPayload,
  type DuckingPayload,
  type LibrespotEventPayload,
  type OutboxCountsPayload,
  type PlaybackSpeedPayload,
  type SessionRestoredPayload,
  type SoundtrackPromptPayload,
  type TravelModePayload,
} from "./qamSnapshotHelpers";
import { DeckifyPillButton } from "../../shared/components/InteractiveRow";
import { QAM_CARD_STYLE, gamepadFocusProps } from "./QamPinnedQueueSection";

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

export function useQamEventSubscriptions(h: QamSubscriptionHandlers): void {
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

export { isSafeQrLandingUrl } from "../../shared/utils/oauthUrl";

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

export const QamOverlayControls: FC<QamOverlayControlsProps> = ({ settings, setSettings }) => (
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

interface QamTvLayoutOverrideProps {
  currentOverride: TvLayoutOverride;
  onSelect: (optId: TvLayoutOverride) => void;
}

export const QamTvLayoutOverride: FC<QamTvLayoutOverrideProps> = ({ currentOverride, onSelect }) => {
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

export const QamStatusBanner: FC<QamStatusBannerProps> = ({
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

export interface PendingClientIdInfo {
  maskedClientId: string;
  expiresInSeconds: number;
}

interface QamAuthAndAlertsProps {
  authenticated: boolean | null;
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

function getQrLoginPrompt(authenticated: boolean, needsReauth: boolean): string {
  if (authenticated && needsReauth) return "Spotify permissions updated. Scan QR to reconnect:";
  if (needsReauth) return "Session expired. Scan QR to reconnect:";
  return "Log in with Spotify on mobile:";
}

function getBookmarkDescription(resilienceStatus: QamAuthAndAlertsProps["resilienceStatus"]): string {
  const heldBookmark = resilienceStatus?.held_bookmark;
  if (heldBookmark?.track_name) {
    return `${heldBookmark.track_name}${heldBookmark.artist ? ` — ${heldBookmark.artist}` : ""}`;
  }
  return resilienceStatus?.held_reason === "remote_active"
    ? "Yielded to active remote device"
    : "Saved playback bookmark";
}

function PendingClientIdBanner(props: {
  maskedClientId: string;
  onConfirm: () => void;
  onReject: () => void;
}) {
  return (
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
          Client ID {props.maskedClientId} was entered on the mobile
          login page. It is only saved if you confirm here.
        </div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, width: "100%" }}>
          <DeckifyPillButton
            data-testid="qam-pending-client-id-confirm"
            onClick={props.onConfirm}
            style={{ flex: 1, minWidth: "auto", minHeight: 36, fontSize: 12, fontWeight: 700 }}
          >
            Confirm &amp; Save
          </DeckifyPillButton>
          <DeckifyPillButton
            data-testid="qam-pending-client-id-reject"
            onClick={props.onReject}
            style={{ flex: 1, minWidth: "auto", minHeight: 36, fontSize: 12, fontWeight: 700 }}
          >
            Reject
          </DeckifyPillButton>
        </Focusable>
      </div>
    </PanelSectionRow>
  );
}

export const QamAuthAndAlerts: FC<QamAuthAndAlertsProps> = ({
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
  const bookmarkDesc = getBookmarkDescription(resilienceStatus);

  return (
    <>
      {authenticated === null && (
        <PanelSectionRow>
          <div
            data-testid="qam-auth-loading-skeleton"
            aria-busy="true"
            style={{
              ...QAM_CARD_STYLE,
              display: "flex",
              flexDirection: "column",
              gap: 8,
              padding: "10px 12px",
            }}
          >
            <div style={{ width: "55%", height: 10, borderRadius: 4, background: "rgba(255,255,255,0.12)" }} />
            <div style={{ width: "85%", height: 10, borderRadius: 4, background: "rgba(255,255,255,0.08)" }} />
          </div>
        </PanelSectionRow>
      )}
      {authenticated !== null && (!authenticated || needsReauth) && (
        <>
          <PanelSectionRow>
            <div style={{ width: "100%", boxSizing: "border-box", padding: "6px 0", textAlign: "center" }}>
              <p style={{ fontSize: 12, opacity: 0.8, margin: qrUrl ? "0 0 8px 0" : 0 }}>
                {getQrLoginPrompt(authenticated, needsReauth)}
              </p>
              {qrUrl && (
                <div style={{ display: "inline-block", padding: 8, background: "#fff", borderRadius: 8 }}>
                  <QRCodeSVG value={qrUrl} size={140} />
                </div>
              )}
            </div>
          </PanelSectionRow>
          {pendingClientId && (
            <PendingClientIdBanner
              maskedClientId={pendingClientId.maskedClientId}
              onConfirm={onConfirmPendingClientId}
              onReject={onRejectPendingClientId}
            />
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
