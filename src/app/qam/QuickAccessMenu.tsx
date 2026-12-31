import { useEffect, useState, useCallback, useRef, FC } from "react";
import { PanelSection, PanelSectionRow, DropdownItem, SliderField, Focusable, ButtonItem } from "@decky/ui";
import { addEventListener, removeEventListener, toaster } from "@decky/api";
import { usePlaybackClock } from "../../shared/hooks/usePlaybackClock";
import { DeckifyPillButton, formatMs } from "../../shared/components/InteractiveRow";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { OAuthQrModal } from "../../shared/components/OAuthQrModal";
import { shouldAcceptSeq } from "../../shared/hooks/usePlaybackStatus";
import { isSpokenContent } from "../../shared/utils/playback";
import { getThemeCssVars, registerThemeDocument, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { useTranslation } from "../../i18n";
import { rpcClient } from "../../core/rpcClient";
import { setStatusFetcher, subscribeStatusPollTick, usePlaybackStore, useStatusSync } from "../../core/stores";
import { backendGetAuthStatus, backendGetDevices, backendGetOfflineOutboxState, backendGetPendingClientId, backendGetStatus, backendSeekPlayback, openExpandedView, runtimeState } from "../../core/pluginRuntime";
import { isFeatureActive, type AudioStreamInfo, type EcoStatusInfo, type EngineSettings, type FeatureStatus, type FsmState, type ResilienceStatusInfo, type SpotifyDevice, type StatusResponse, type TrackMeta, type TvLayoutOverride } from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";

import { applyStatusSnapshot } from "./qamSnapshotHelpers";

export { isSafeQrLandingUrl } from "./QamQrLoginPanel";

import { QamMiniPlayer, QamPodcastControls, QamSecondaryControls, useQamTransportActions } from "./QamControlsLeaf";
import { PendingClientIdInfo, QamAuthAndAlerts, QamStatusBanner, useQamEventSubscriptions } from "./QamQrLoginPanel";
import { QamOfflineOutboxCard, QamPinnedStrip, useQamEngineActions, useQamOutboxAndSettingsActions } from "./QamPinnedQueueSection";

function renderQamDjInterludeBar(positionSec: number) {
  const pct = Math.min(100, Math.max(8, ((positionSec * 1000) / 25000) * 100));
  return (
    <PanelSectionRow>
      <div style={{ width: "100%", padding: "4px 0" }}>
        <div className="deckify-flex-between deckify-tabular" style={{ fontSize: 11, opacity: 0.7, marginBottom: 4 }}>
          <span>{formatMs(positionSec * 1000)}</span>
          <span>DJ X</span>
        </div>
        <div style={{ width: "100%", height: 4, borderRadius: 2, background: "rgba(255, 255, 255, 0.2)", overflow: "hidden" }}>
          <div style={{ width: `${pct}%`, height: "100%", background: "var(--deckify-accent, #1DB954)", borderRadius: 2, transition: "width 0.25s linear" }} />
        </div>
      </div>
    </PanelSectionRow>
  );
}

export const QamProgressLeaf: FC<{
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
    playbackSpeed,
    onSeekCommit,
  });
  const durationSec = Math.floor(durationMs / 1000);
  const positionSec = Math.floor(clock.positionMs / 1000);
  const progressPct = durationMs > 0 ? Math.min(100, Math.max(0, (clock.positionMs / durationMs) * 100)) : 0;

  if (durationSec <= 0 && mediaType === "dj_interlude") {
    return renderQamDjInterludeBar(positionSec);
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
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [needsReauth, setNeedsReauth] = useState<boolean>(false);
  const [qrUrl, setQrUrl] = useState<string | null>(null);
  const [addAccountModalOpen, setAddAccountModalOpen] = useState<boolean>(false);
  const authExpiredToastShownRef = useRef<boolean>(false);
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
    needsReauth, setNeedsReauth, qrUrl, setQrUrl, addAccountModalOpen, setAddAccountModalOpen,
    authExpiredToastShownRef, pendingClientId, setPendingClientId,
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

export type QamState = ReturnType<typeof useQamState>;

async function syncQamPendingClientId(st: QamState, mountedRef: { current: boolean }): Promise<void> {
  const pending = await backendGetPendingClientId().catch(() => null);
  if (!mountedRef.current || !pending) return;
  if (pending.pending) {
    st.setPendingClientId({
      maskedClientId: pending.masked_client_id ?? "",
      expiresInSeconds: pending.expires_in_seconds ?? 0,
    });
    return;
  }
  /* v8 ignore start -- defensive guard: clears QR only while unconfirmed pendingClientId is active */
  if (st.pendingClientId && !st.pendingClientIdConfirmedRef.current) {
    st.setQrUrl(null);
  }
  /* v8 ignore stop -- end defensive guard: clears QR only while unconfirmed pendingClientId is active */
  st.setPendingClientId(null);
}

async function syncQamAuthAndPending(st: QamState, mountedRef: { current: boolean }): Promise<void> {
  const auth = await backendGetAuthStatus().catch(() => null);
  if (!mountedRef.current) return;
  if (auth) {
    st.setAuthenticated(auth.authenticated);
    st.setNeedsReauth(auth.needs_reauth);
    if (auth.authenticated && !auth.needs_reauth) {
      st.authExpiredToastShownRef.current = false;
      if (st.qrUrl) {
        st.setQrUrl(null);
        st.setPendingClientId(null);
      }
    }
  }
  // Gap-fix 47-02: lightweight pending check, only while the QR login
  // is open and only on this existing refresh interval.
  if (!st.qrUrl || (auth && auth.authenticated && !auth.needs_reauth)) return;
  await syncQamPendingClientId(st, mountedRef);
}

function useQamRefreshers(s: QamState) {
  // Ensure statusSync invokes pluginRuntime.backendGetStatus (same rpcClient.getStatus in prod, mockable in legacy QAM tests).
  setStatusFetcher(backendGetStatus);
  const { refreshStatus: triggerStatusSync } = useStatusSync();
  const storeStatus = usePlaybackStore((st) => st.status as StatusResponse | null);
  const lastStatusRef = useRef<StatusResponse | null>(null);
  const mountedRef = useRef(true);
  const sRef = useRef(s);
  sRef.current = s;

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  useEffect(() => {
    if (!storeStatus || !mountedRef.current) return;
    if (!shouldAcceptSeq(lastStatusRef.current, storeStatus.seq, storeStatus.boot_id)) return;
    lastStatusRef.current = storeStatus;
    applyStatusSnapshot(storeStatus, sRef.current);
  }, [storeStatus]);

  const refreshStatus = useCallback(async () => {
    if (!mountedRef.current) return;
    const st = sRef.current;
    try {
      const status = await triggerStatusSync();
      if (!mountedRef.current) return;
      if (status && shouldAcceptSeq(lastStatusRef.current, status.seq, status.boot_id)) {
        lastStatusRef.current = status;
        applyStatusSnapshot(status, st);
      }
      await syncQamAuthAndPending(st, mountedRef);
    } catch (err: unknown) {
      console.debug("[Deckify QAM] refreshStatus failed", err);
    }
  }, [triggerStatusSync]);

  const refreshDevices = useCallback(async () => {
    const st = sRef.current;
    try {
      const res = await backendGetDevices();
      if (!mountedRef.current) return;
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
      if (!mountedRef.current) return;
      if (res && typeof res === "object") {
        st.setOutboxPendingCount(Number(res.pending_count ?? 0));
        st.setOutboxFailedCount(Number(res.failed_count ?? 0));
      }
    } catch (err: unknown) {
      console.debug("[Deckify QAM] refreshOutboxState failed", err);
    }
  }, []);

  useEffect(() => {
    void refreshDevices();
    void refreshOutboxState();
    return subscribeStatusPollTick(() => {
      if (!mountedRef.current) return;
      void syncQamAuthAndPending(sRef.current, mountedRef);
    });
  }, [refreshDevices, refreshOutboxState]);

  return { refreshStatus, refreshDevices, refreshOutboxState };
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

const STEAM_ID64_RE = /^\d{17}$/;

function readActiveSteamId64(): string | null {
  try {
    const win = window as unknown as {
      SteamClient?: { User?: { CurrentUser?: { strSteamID?: string } } };
      App?: { GetCurrentUser?: () => { strSteamID?: string; steamid?: string } };
    };
    const candidate =
      win.SteamClient?.User?.CurrentUser?.strSteamID ??
      (() => {
        const user = win.App?.GetCurrentUser?.();
        return user?.strSteamID || user?.steamid;
      })();
    return typeof candidate === "string" && STEAM_ID64_RE.test(candidate) ? candidate : null;
  } catch {
    // defensive: ignore missing Steam client globals
    return null;
  }
}

function getQamProfileLabel(p: QamProfileEntry): string {
  return (p.nickname || p.display_name || p.spotify_user_id || p.profile_id || "").trim();
}

async function handleQamProfileSwitch(params: {
  targetId: string;
  activeProfileId: string;
  profiles: QamProfileEntry[];
  setActiveProfileId: (id: string) => void;
  setIsSwitching: (b: boolean) => void;
  onSwitched: () => void;
  onAddAccount: () => void;
  t: ReturnType<typeof useTranslation>["t"];
}): Promise<void> {
  const { targetId, activeProfileId, profiles, setActiveProfileId, setIsSwitching, onSwitched, onAddAccount, t } = params;
  if (targetId === "__add_account__") {
    onAddAccount();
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
}

const QamProfileSwitcher: FC<{ onSwitched: () => void; onAddAccount: () => void }> = ({ onSwitched, onAddAccount }) => {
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
      rpcClient.notifyActiveSteamUser(steamId).then((res) => {
        if (!res?.switched) return;
        const name = String(res.profile_name || res.display_name || res.active_profile_id || "");
        toaster.toast({ title: "Deckify", body: t("accounts.switchedToast", { name }), duration: 3000 });
        void loadProfiles();
        onSwitched();
      }).catch(() => {});
    }
    const unsub = addEventListener<[Record<string, unknown>]>("profiles_changed", (payload) => {
      if (payload && Array.isArray(payload.profiles)) setProfiles(payload.profiles as QamProfileEntry[]);
      if (payload && typeof payload.active_profile_id === "string") setActiveProfileId(payload.active_profile_id);
    });
    return () => { removeEventListener("profiles_changed", unsub); };
  }, [loadProfiles, onSwitched, t]);

  if (profiles.length === 0) return null;
  if (profiles.length === 1) {
    return (
      <PanelSectionRow>
        <DeckifyPillButton
          data-testid="qam-add-account-btn"
          onClick={onAddAccount}
          style={{ width: "100%", minHeight: 36, fontSize: 12, fontWeight: 600 }}
        >
          {t("accounts.addAccount")}
        </DeckifyPillButton>
      </PanelSectionRow>
    );
  }
  const options = [
    ...profiles.map((p) => ({
      data: p.profile_id,
      label: `${getQamProfileLabel(p)}${p.profile_id === activeProfileId ? ` (${t("accounts.activeBadge")})` : ""}`,
    })),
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
        onChange={(opt) => void handleQamProfileSwitch({
          targetId: String(opt.data ?? ""), activeProfileId, profiles, setActiveProfileId, setIsSwitching, onSwitched, onAddAccount, t,
        })}
      />
    </PanelSectionRow>
  );
};

const QamQuarantineBanner: FC<{ t: ReturnType<typeof useTranslation>["t"] }> = ({ t }) => (
  <PanelSectionRow>
    <div
      data-testid="qam-quarantine-banner"
      className="deckify-qam-card deckify-flex-col"
      style={{
        background: "rgba(255, 193, 7, 0.12)",
        borderColor: "rgba(255, 193, 7, 0.35)",
        gap: 6,
      }}
    >
      <div style={{ fontSize: 12, fontWeight: 600, color: "#FFD54F", lineHeight: 1.35 }}>
        {t("safeMode.qamQuarantineBanner")}
      </div>
      <DeckifyPillButton
        data-testid="qam-quarantine-action-btn"
        onClick={() => openExpandedView()}
        style={{
          minHeight: 32, padding: "4px 10px", fontSize: 11, fontWeight: 700, borderRadius: 6,
          border: "1px solid rgba(255, 193, 7, 0.45)", background: "rgba(255, 193, 7, 0.16)", color: "#FFD54F",
        }}
      >
        {t("safeMode.qamQuarantineAction")}
      </DeckifyPillButton>
    </div>
  </PanelSectionRow>
);

const QamEcoQuickActions: FC<{
  tvHudOn: boolean;
  onToggleTvHud: () => void;
  onEnterPocket: () => void;
  t: ReturnType<typeof useTranslation>["t"];
}> = ({ tvHudOn, onToggleTvHud, onEnterPocket, t }) => (
  <PanelSectionRow>
    <Focusable data-testid="qam-eco44-quick-actions" flow-children="horizontal" className="deckify-flex-row" style={{ gap: 6, width: "100%" }}>
      <DeckifyPillButton
        data-testid="qam-tv-mini-hud-toggle"
        onClick={onToggleTvHud}
        style={{
          flex: 1, minWidth: "auto", minHeight: 34, padding: "4px 8px", fontSize: 11, fontWeight: 600, borderRadius: 8,
          border: tvHudOn ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid var(--deckify-border, rgba(255,255,255,0.10))",
          background: tvHudOn ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.22)" : "var(--deckify-surface, #1A222C)",
          color: tvHudOn ? "var(--deckify-accent-text, #1DB954)" : "var(--deckify-text, #FFFFFF)",
        }}
      >
        {t("tvMiniHud.toggleLabel")}
      </DeckifyPillButton>
      <DeckifyPillButton
        data-testid="qam-pocket-mode-btn"
        onClick={onEnterPocket}
        style={{
          flex: 1, minWidth: "auto", minHeight: 34, padding: "4px 8px", fontSize: 11, fontWeight: 600, borderRadius: 8,
          border: "1px solid var(--deckify-border, rgba(255,255,255,0.10))",
          background: "var(--deckify-surface, #1A222C)",
          color: "var(--deckify-text, #FFFFFF)",
        }}
      >
        {t("pocketMode.title")}
      </DeckifyPillButton>
    </Focusable>
  </PanelSectionRow>
);

const QamIdleCard: FC<{ t: ReturnType<typeof useTranslation>["t"] }> = ({ t }) => (
  <PanelSectionRow>
    <div className="deckify-qam-card">
      <div style={{ fontSize: 14, fontWeight: 700, lineHeight: 1.25, marginBottom: 2 }}>{t("qam.idleTitle")}</div>
      <div className="deckify-muted" style={{ fontSize: 12, fontWeight: 400, lineHeight: 1.4 }}>
        {t("qam.idleBody")}
      </div>
    </div>
  </PanelSectionRow>
);

const QamOpenDeckifyCta: FC = () => (
  <PanelSectionRow>
    <div data-testid="qam-open-deckify-cta" className="deckify-qam" style={{ width: "100%" }}>
      <ButtonItem layout="below" onClick={openExpandedView}>
        <span className="deckify-qam-cta">Open Deckify (Full Screen)</span>
      </ButtonItem>
    </div>
  </PanelSectionRow>
);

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
      <QamProfileSwitcher onSwitched={handleProfileSwitched} onAddAccount={() => s.setAddAccountModalOpen(true)} />
      <QamStatusBanner
        fsmState={s.fsmState} fsmReason={s.fsmReason} deviceScope={s.deviceScope}
        remoteDeviceName={s.remoteDeviceName} activeBackend={s.settings.audio_backend || "librespot"}
        switchingToDeck={s.switchingToDeck} error={s.error}
        onRefreshStatus={() => void refreshStatus()}
        onStartEngine={() => void engine.handleToggleEngine(true)}
        onSwitchToDeck={() => void engine.handleSwitchToDeck()}
      />
      {hasQuarantinedFeature && <QamQuarantineBanner t={t} />}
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
      {s.authenticated && !s.needsReauth && !s.trackMeta?.name && <QamIdleCard t={t} />}
      <QamOpenDeckifyCta />
      <QamPinnedStrip
        pinnedPlaylists={s.settings.pinned_playlists || []}
        activeContextUri={s.optimisticContextUri ?? s.contextUri}
        onQuickPlayPinned={actions.handleQuickPlayPinned}
      />
      <QamEcoQuickActions
        tvHudOn={(s.settings.tv_mini_hud_mode ?? "auto") === "on"}
        onToggleTvHud={() => void actions.handleToggleTvMiniHud()}
        onEnterPocket={actions.handleEnterPocketMode}
        t={t}
      />
      <DeckifyErrorBoundary mode="card" label={t("qam.quickActions")} tryAgainLabel={t("common.tryAgain")} errorMessage={t("common.errorLoadSection")}>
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
      </DeckifyErrorBoundary>
    </PanelSection>
  );
}

export const QuickAccessMenu: FC = () => {
  const { t } = useTranslation();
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

  const { authExpiredToastShownRef, setAuthenticated, setNeedsReauth, setPendingClientId, setQrUrl } = s;
  useEffect(() => {
    const unsubComplete = addEventListener("oauth_complete", () => {
      authExpiredToastShownRef.current = false;
      setAuthenticated(true);
      setNeedsReauth(false);
      setQrUrl(null);
      setPendingClientId(null);
      void refreshStatus();
    });
    const unsubExpired = addEventListener("auth_expired", () => {
      setAuthenticated(false);
      if (!authExpiredToastShownRef.current) {
        authExpiredToastShownRef.current = true;
        toaster.toast({ title: "Deckify", body: t("qam.sessionExpiredToast"), duration: 4000 });
      }
    });
    return () => {
      removeEventListener("oauth_complete", unsubComplete);
      removeEventListener("auth_expired", unsubExpired);
    };
  }, [refreshStatus, authExpiredToastShownRef, setAuthenticated, setNeedsReauth, setPendingClientId, setQrUrl, t]);

  const showActionError = useCallback((message?: string | null) => {
    toaster.toast({ title: "Deckify", body: t("qam.actionFailedToast", { message: message || "Request failed" }), duration: 3000 });
  }, [t]);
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
      {s.addAccountModalOpen && (
        <OAuthQrModal
          open
          purpose="add_account"
          onClose={() => s.setAddAccountModalOpen(false)}
          onSuccess={() => {
            s.authExpiredToastShownRef.current = false;
            void refreshStatus();
          }}
        />
      )}
    </div>
  );
};
