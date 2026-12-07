import { useEffect, useState, useCallback, useRef, FC, ReactNode } from "react";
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
  FaMoon,
} from "react-icons/fa";
import { QRCodeSVG } from "qrcode.react";
import { usePlaybackClock } from "../../shared/hooks/usePlaybackClock";
import { formatMs, focusHalo } from "../../shared/components/InteractiveRow";
import { DeckifyImage } from "../../shared/components/DeckifyImage";
import { DeckifyErrorBoundary } from "../../shared/components/DeckifyErrorBoundary";
import { PlaybackStatusPill, isDegradedFsmState } from "../../components/common/PlaybackStatusPill";
import { deriveFsmState, shouldAcceptSeq } from "../../hooks/usePlaybackStatus";
import { createStepAccumulator, createTrailingCoalescer } from "../../core/coalesce";
import { isSpokenContent, getNextCycleSpeed, formatPlaybackSpeed } from "../../shared/utils/playback";
import { getThemeCssVars, registerThemeDocument, useAccentTheme } from "../../core/themeBus";
import { getSemanticThemeVars } from "../../core/styles";
import { useTranslation } from "../../i18n";
import { SETTINGS_META } from "../../contracts/settingsMeta";
import {
  activeGameListeners,
  applyThemeBusSync,
  backendBindCurrentMusicToGame,
  backendClearOfflineOutbox,
  backendControlPlayback,
  backendGetAuthStatus,
  backendGetDevices,
  backendGetDuckingState,
  backendGetOfflineOutboxState,
  backendGetStatus,
  backendQuickPlayPinned,
  backendReplayOfflineMutations,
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
  openExpandedView,
  runtimeState,
  syncRuntimeStatus,
} from "../../core/pluginRuntime";
import {
  isFeatureActive,
  type AudioStreamInfo,
  type EcoStatusInfo,
  type EngineSettings,
  type FsmState,
  type PinnedPlaylistItem,
  type ResilienceStatusInfo,
  type SpotifyDevice,
  type StatusResponse,
  type TrackMeta,
  type TvLayoutOverride,
} from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
interface PinnedPillProps {
  pill: PinnedPlaylistItem;
  isActive: boolean;
  fallbackIcon: ReactNode;
  onClick: () => void;
}

const PinnedPill: FC<PinnedPillProps> = ({ pill, isActive, fallbackIcon, onClick }) => {
  const [focused, setFocused] = useState(false);

  return (
    <Focusable
      noFocusRing
      onClick={onClick}
      onActivate={onClick}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onGamepadFocus={() => setFocused(true)}
      onGamepadBlur={() => setFocused(false)}
      data-deckify-pinned-pill="true"
      data-focused={focused ? "true" : "false"}
      style={{
        ...focusHalo(focused),
        minHeight: 36,
        maxWidth: 140,
        minWidth: "auto",
        padding: "4px 8px",
        borderRadius: 16,
        gap: 8,
        display: "inline-flex",
        alignItems: "center",
        flexShrink: 0,
        cursor: "pointer",
        border: focused
          ? "1px solid #fff"
          : isActive
          ? "1px solid var(--deckify-accent, #1DB954)"
          : "1px solid rgba(255,255,255,0.12)",
        background: focused
          ? isActive
            ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.28)"
            : "rgba(255, 255, 255, 0.18)"
          : isActive
          ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)"
          : "rgba(255, 255, 255, 0.08)",
        color: isActive ? "var(--deckify-accent, #1DB954)" : "#fff",
      }}
    >
      <DeckifyImage
        src={pill.image_url}
        width={20}
        height={20}
        style={{ borderRadius: 4, flexShrink: 0 }}
        fallback={fallbackIcon}
      />
      <span
        style={{
          fontSize: 12,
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

export const QuickAccessMenu: FC = () => {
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
  const dockToastEnabledRef = useRef<boolean | undefined>(settings.dock_toast_enabled);
  dockToastEnabledRef.current = settings.dock_toast_enabled;
  const [resilienceStatus, setResilienceStatus] = useState<ResilienceStatusInfo | null>(null);
  const [ecoStatus, setEcoStatus] = useState<EcoStatusInfo | null>(null);
  const { featureStatuses } = useFeatureStatuses();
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
  const lastStatusRef = useRef<StatusResponse | null>(null);
  const resilienceToastEnabledRef = useRef<boolean | undefined>(settings.resilience_toast_enabled);
  resilienceToastEnabledRef.current = settings.resilience_toast_enabled;

  const clock = usePlaybackClock({
    serverPositionMs,
    isPlaying,
    durationMs,
    trackId: trackMeta?.track_id || trackMeta?.id,
    onSeekCommit: async (targetMs) => {
      try {
        await backendSeekPlayback(targetMs, "");
      } catch {}
    },
  });

  const refreshStatus = useCallback(async () => {
    try {
      const status = await backendGetStatus();
      if (!status) return;
      if (!shouldAcceptSeq(lastStatusRef.current, status.seq, status.boot_id)) {
        return;
      }
      lastStatusRef.current = status;
      setFsmState(deriveFsmState(status));
      setFsmReason(status.error_message ?? null);
      setDeviceScope(status.device_scope === "remote" ? "remote" : "local");
      setRemoteDeviceName(status.device_name ?? status.active_device?.name ?? null);
      syncRuntimeStatus(status);
      setRunning(Boolean(status.running || status.librespot_running || status.spotify_client_running));
      if (status.settings) {
        setSettings((prev) => ({ ...prev, ...status.settings }));
      }
      const t = status.track || status.track_meta;
      if (t) setTrackMeta(t);
      setIsPlaying(Boolean(status.is_playing));
      setServerPositionMs(status.position_ms || 0);
      setDurationMs(status.duration_ms || t?.duration_ms || 0);
      if (typeof status.volume === "number") setVolume(status.volume);
      setShuffleState(Boolean(status.shuffle_state));
      setRepeatState(status.repeat_state || "off");
      setIsLiked(Boolean(status.is_liked));
      setContextUri(status.context_uri ?? null);
      setAudioStreamInfo(status.audio_stream_info || null);
      if (status.resilience_status !== undefined) {
        setResilienceStatus(status.resilience_status ?? null);
      }
      if (status.eco_status !== undefined) {
        setEcoStatus(status.eco_status ?? null);
      }
      if (typeof status.playback_speed === "number") {
        setPlaybackSpeed(status.playback_speed);
      }
      if (typeof status.travel_mode_enabled === "boolean") {
        setTravelModeEnabled(status.travel_mode_enabled);
      }
      if (status.active_device?.id) setActiveDeviceId(status.active_device.id);

      const auth = await backendGetAuthStatus().catch(() => null);
      if (auth) {
        setAuthenticated(auth.authenticated);
        setNeedsReauth(auth.needs_reauth);
      }
    } catch {}
  }, []);

  const refreshDevices = useCallback(async () => {
    try {
      const res = await backendGetDevices();
      if (res.ok && res.devices) {
        setDevices(res.devices);
        const resLocalName = (res as { local_device_name?: string }).local_device_name;
        if (typeof resLocalName === "string" && resLocalName.trim()) {
          setLocalDeviceName(resLocalName.trim());
        }
        const act = res.devices.find((d) => d.is_active);
        if (act) setActiveDeviceId(act.id);
      }
    } catch {}
  }, []);

  const refreshOutboxState = useCallback(async () => {
    try {
      const res = await backendGetOfflineOutboxState();
      if (res && typeof res === "object") {
        setOutboxPendingCount(Number(res.pending_count ?? 0));
        setOutboxFailedCount(Number(res.failed_count ?? 0));
      }
    } catch {}
  }, []);

  useEffect(() => {
    refreshStatus();
    refreshDevices();
    refreshOutboxState();
    const interval = setInterval(() => {
      refreshStatus();
    }, 3000);
    return () => clearInterval(interval);
  }, [refreshStatus, refreshDevices, refreshOutboxState]);

  useEffect(() => {
    backendGetDuckingState().then((state) => {
      if (state) {
        setIsDucked(Boolean(state.is_ducked));
        setHasGameOverride(Boolean(state.has_game_override));
        if (typeof state.effective_volume === "number") {
          setEffectiveVolume(state.effective_volume);
        }
      }
    }).catch(() => {});

    const unsubDucking = addEventListener<[any]>("ducking_state_changed", (data: any) => {
      if (!data) return;
      setIsDucked(Boolean(data.is_ducked));
      setHasGameOverride(Boolean(data.has_game_override));
      if (typeof data.effective_volume === "number") {
        setEffectiveVolume(data.effective_volume);
      }
    });

    activeGameListeners.add(setActiveGameAppId);
    setActiveGameAppId(runtimeState.currentRunningAppId);
    const unsubPrompt = addEventListener<[any]>("soundtrack_prompt_switch", (data: any) => {
      try {
        const gameName = data?.app_name ? ` for ${data.app_name}` : "";
        toaster.toast({
          title: "Deckify Soundtrack",
          body: `Soundtrack ready${gameName}. Open Deckify to switch.`,
          duration: 4500,
        });
      } catch {}
    });
    const unsubDock = addEventListener<[any]>("dock_audio_switched", (data: any) => {
      try {
        if (!data || data.toast_enabled === false || dockToastEnabledRef.current === false) {
          return;
        }
        const sinkLabel = data.sink_label || data.sink || "Audio Output";
        let body = "";
        if (data.action === "docked") {
          body = `Docked audio -> ${sinkLabel}`;
        } else if (data.action === "undocked") {
          body = `Undocked audio -> ${sinkLabel}`;
        } else if (data.action === "error") {
          body = "Dock audio switch failed — kept current audio output. Check PipeWire sinks in Settings.";
        }
        if (body) {
          toaster.toast({
            title: "Deckify",
            body,
            duration: 3500,
          });
        }
      } catch {}
    });

    const unsubLibre = addEventListener<[any]>("librespot_event", (ev: any) => {
      if (!ev || typeof ev !== "object") return;
      if (ev.event === "playing" || ev.event === "started") {
        setIsPlaying(true);
      } else if (ev.event === "paused" || ev.event === "stopped" || ev.event === "session_disconnected") {
        setIsPlaying(false);
      }
      if (typeof ev.position_ms === "number") {
        setServerPositionMs(ev.position_ms);
      }
      if (typeof ev.duration_ms === "number") {
        setDurationMs(ev.duration_ms);
      }
      if (typeof ev.volume === "number") {
        setVolume(ev.volume);
      }
    });

    const unsubTrackMeta = addEventListener<[any]>("track_metadata", (meta: any) => {
      if (!meta || typeof meta !== "object") return;
      setTrackMeta(meta);
      if (typeof meta.duration_ms === "number" && meta.duration_ms > 0) {
        setDurationMs(meta.duration_ms);
      }
      if (typeof meta.is_liked === "boolean") {
        setIsLiked(meta.is_liked);
      }
    });

    const unsubResilience = addEventListener<[any]>("resilience_status", (data: any) => {
      if (data && typeof data === "object") {
        setResilienceStatus(data as ResilienceStatusInfo);
      }
    });

    const unsubEco = addEventListener<[unknown]>("eco_status_changed", (data: unknown) => {
      if (data && typeof data === "object") {
        const nextEco = data as EcoStatusInfo;
        setEcoStatus(nextEco);
        runtimeState.cachedAnimationsSuspended = Boolean(nextEco.animations_suspended);
        applyThemeBusSync();
      }
    });

    const unsubRestored = addEventListener<[any]>("session_restored", (data: any) => {
      try {
        if (!data || data.toast_enabled === false || resilienceToastEnabledRef.current === false) {
          return;
        }
        const trackLabel = data.track_name
          ? `${data.track_name}${data.artist ? ` — ${data.artist}` : ""}`
          : "previous session";
        toaster.toast({
          title: "Deckify",
          body: `Resumed ${trackLabel}`,
          duration: 3000,
        });
      } catch {}
    });

    const unsubPlaybackSpeed = addEventListener<[any]>("playback_speed_changed", (data: any) => {
      if (data && typeof data.speed === "number") {
        setPlaybackSpeed(data.speed);
      }
    });

    const unsubTravelMode = addEventListener<[any]>("travel_mode_changed", (data: any) => {
      if (data && typeof data.travel_mode_enabled === "boolean") {
        setTravelModeEnabled(data.travel_mode_enabled);
      }
    });

    const syncOutboxCounts = (data: any) => {
      if (!data || typeof data !== "object") return;
      if (typeof data.pending_count === "number") {
        setOutboxPendingCount(Math.max(0, data.pending_count));
      }
      if (typeof data.failed_count === "number") {
        setOutboxFailedCount(Math.max(0, data.failed_count));
      }
    };
    const unsubOutboxReady = addEventListener<[any]>("offline_outbox_ready", syncOutboxCounts);
    const unsubOutboxUpdated = addEventListener<[any]>("offline_outbox_updated", syncOutboxCounts);

    return () => {
      activeGameListeners.delete(setActiveGameAppId);
      removeEventListener("ducking_state_changed", unsubDucking);
      removeEventListener("soundtrack_prompt_switch", unsubPrompt);
      removeEventListener("dock_audio_switched", unsubDock);
      removeEventListener("librespot_event", unsubLibre);
      removeEventListener("track_metadata", unsubTrackMeta);
      removeEventListener("resilience_status", unsubResilience);
      removeEventListener("eco_status_changed", unsubEco);
      removeEventListener("session_restored", unsubRestored);
      removeEventListener("playback_speed_changed", unsubPlaybackSpeed);
      removeEventListener("travel_mode_changed", unsubTravelMode);
      removeEventListener("offline_outbox_ready", unsubOutboxReady);
      removeEventListener("offline_outbox_updated", unsubOutboxUpdated);
    };
  }, []);

  const handleRestoreBookmark = async () => {
    try {
      const res = await backendRestoreBookmark();
      if (res?.ok) {
        setResilienceStatus((prev) => (prev ? { ...prev, held_bookmark: null, held_reason: null } : prev));
        await refreshStatus();
      } else if (res?.error) {
        toaster.toast({ title: "Deckify", body: res.error, duration: 3000 });
      }
    } catch {
      toaster.toast({ title: "Deckify", body: "Failed to restore bookmark", duration: 3000 });
    }
  };

  const handleWakeAndPlay = async () => {
    try {
      const res = await backendControlPlayback("play", "");
      if (res?.ok === false) {
        toaster.toast({
          title: "Deckify",
          body: "Could not wake playback engine — open Settings to check engine status.",
          duration: 3500,
        });
      } else {
        setEcoStatus((prev) => (prev ? { ...prev, engine_sleeping: false } : prev));
        await refreshStatus();
      }
    } catch {
      toaster.toast({
        title: "Deckify",
        body: "Could not wake playback engine — open Settings to check engine status.",
        duration: 3500,
      });
    }
  };

  const handleQuickBind = async () => {
    if (!activeGameAppId) return;
    try {
      const mainApp = Router?.MainRunningApp;
      const mainAppId = Number(mainApp?.appid);
      const runningAppName =
        mainAppId === activeGameAppId && typeof mainApp?.display_name === "string"
          ? mainApp.display_name.trim()
          : "";
      const res = await backendBindCurrentMusicToGame(activeGameAppId, runningAppName);
      toaster.toast({
        title: "Deckify",
        body: res?.ok ? "Music bound to current game!" : res?.error || "Failed to bind music to game",
        duration: 3000,
      });
    } catch {
      toaster.toast({ title: "Deckify", body: "Failed to bind music to game", duration: 3000 });
    }
  };

  const handleQuickPlayPinned = async (pill: PinnedPlaylistItem) => {
    setOptimisticContextUri(pill.uri);
    try {
      const res = await backendQuickPlayPinned(pill.uri, pill.type);
      if (!res?.ok) {
        setOptimisticContextUri(null);
        toaster.toast({
          title: "Deckify",
          body: res?.error || "Failed to start pinned playlist — check Spotify connection or engine",
          duration: 3000,
        });
      } else {
        setContextUri(pill.uri);
        runtimeState.cachedContextUri = pill.uri;
        setOptimisticContextUri(null);
        refreshStatus();
      }
    } catch {
      setOptimisticContextUri(null);
      toaster.toast({
        title: "Deckify",
        body: "Failed to start pinned playlist — check Spotify connection or engine",
        duration: 3000,
      });
    }
  };

  const handleToggleEngine = async (enable: boolean) => {
    setToggling(true);
    setError(null);
    try {
      if (enable) {
        const res = await backendStart();
        if (!res.ok) throw new Error(res.error || "Failed to start audio engine");
      } else {
        await backendStop();
      }
      await refreshStatus();
    } catch (err: any) {
      setError(err?.message || String(err));
    } finally {
      setToggling(false);
    }
  };

  const showActionError = useCallback((message?: string | null) => {
    toaster.toast({
      title: "Deckify",
      body: `Action failed: ${message || "Request failed"}. Try again in a moment.`,
      duration: 3000,
    });
  }, []);

  const refreshStatusRef = useRef(refreshStatus);
  refreshStatusRef.current = refreshStatus;

  const volumeCoalescerRef = useRef(
    createTrailingCoalescer<number>(220, async (val) => {
      try {
        const res = await backendSetVolume(val);
        if (res && res.ok === false) {
          showActionError(res.error);
        }
      } catch (err: any) {
        showActionError(err?.message || String(err));
      }
    }),
  );

  const trackStepAccumulatorRef = useRef(
    createStepAccumulator(150, async (netSteps) => {
      const action = netSteps > 0 ? "next" : "previous";
      try {
        const res = await backendControlPlayback(action, "");
        if (res && res.ok === false) {
          showActionError(res.error);
        }
      } catch (err: any) {
        showActionError(err?.message || String(err));
      }
      void refreshStatusRef.current();
    }),
  );

  useEffect(() => {
    const volCoalescer = volumeCoalescerRef.current;
    const stepAccumulator = trackStepAccumulatorRef.current;
    return () => {
      volCoalescer.cancel();
      stepAccumulator.cancel();
    };
  }, []);

  const handlePlayPause = async () => {
    try {
      const res = await backendControlPlayback(isPlaying ? "pause" : "play", "");
      if (res && res.ok === false) {
        showActionError(res.error);
      }
    } catch (err: any) {
      showActionError(err?.message || String(err));
    }
    refreshStatus();
  };

  const handleNext = () => {
    trackStepAccumulatorRef.current.step(1);
  };

  const handlePrev = () => {
    trackStepAccumulatorRef.current.step(-1);
  };

  const handleSeek = (sec: number) => {
    clock.scrubTo(sec * 1000);
  };

  const handleSeekDelta = (deltaSec: number) => {
    clock.scrubDelta(deltaSec * 1000);
  };

  const handleCycleSpeed = async () => {
    const next = getNextCycleSpeed(playbackSpeed);
    try {
      const res = await backendSetPlaybackSpeed(next);
      if (res?.ok) {
        setPlaybackSpeed(res.speed ?? next);
      } else if (res?.unsupported_backend) {
        toaster.toast({
          title: "Deckify",
          body: "Playback speed requires the Official Spotify Client engine.",
          duration: 3000,
        });
      } else {
        toaster.toast({
          title: "Deckify",
          body: res?.error || "Failed to change playback speed — please try again.",
          duration: 3000,
        });
      }
    } catch {
      toaster.toast({
        title: "Deckify",
        body: "Failed to change playback speed — please try again.",
        duration: 3000,
      });
    }
  };

  const handleToggleShuffle = async () => {
    const next = !shuffleState;
    setShuffleState(next);
    await backendSetShuffle(next, "");
  };

  const handleCycleRepeat = async () => {
    const order: ("off" | "context" | "track")[] = ["off", "context", "track"];
    const next = order[(order.indexOf(repeatState) + 1) % order.length];
    setRepeatState(next);
    await backendSetRepeat(next, "");
  };

  const handleToggleLike = async () => {
    const tid = trackMeta?.track_id || trackMeta?.id;
    if (!tid) return;
    const res = await backendToggleLike(tid, null);
    if (res.ok) {
      const next = Boolean(res.is_liked);
      setIsLiked(next);
      runtimeState.cachedIsLiked = next;
    }
  };

  const handleVolumeChange = (val: number) => {
    setVolume(val);
    runtimeState.cachedVolume = val;
    volumeCoalescerRef.current.trigger(val);
  };

  const handleSwitchToDeck = async () => {
    if (switchingToDeck) return;
    setSwitchingToDeck(true);
    try {
      let candidateDevices = devices;
      let targetName = localDeviceName || settings.device_name || "Deckify";
      if (!candidateDevices.length) {
        const devRes = await backendGetDevices();
        if (devRes.ok && devRes.devices) {
          candidateDevices = devRes.devices;
          setDevices(devRes.devices);
        }
        const devLocalName = (devRes as { local_device_name?: string }).local_device_name;
        if (typeof devLocalName === "string" && devLocalName.trim()) {
          targetName = devLocalName.trim();
          setLocalDeviceName(targetName);
        }
      }
      const normalizedTarget = targetName.trim().toLowerCase();
      const localDevice =
        candidateDevices.find((d) => d.name?.trim().toLowerCase() === normalizedTarget) ||
        candidateDevices.find((d) => d.name?.trim().toLowerCase().includes("deck")) ||
        candidateDevices.find((d) => !d.is_active);
      if (!localDevice?.id) {
        showActionError("Local Deck device is not available");
        return;
      }
      const res = await backendTransferPlayback(localDevice.id);
      if (res && res.ok === false) {
        showActionError(res.error);
        return;
      }
      setActiveDeviceId(localDevice.id);
      await refreshStatus();
      await refreshDevices();
    } catch (err: any) {
      showActionError(err?.message || String(err));
    } finally {
      setSwitchingToDeck(false);
    }
  };

  const handleTransfer = async (option: { data: string; label: string }) => {
    setActiveDeviceId(option.data);
    await backendTransferPlayback(option.data);
    refreshDevices();
  };

  const handleStartLogin = async () => {
    try {
      const res = await backendStartOAuth("qr");
      if (res.ok && res.landing_url) {
        setQrUrl(res.landing_url);
      }
    } catch {}
  };

  const isPodcast = isSpokenContent(trackMeta);
  const activeBackend = settings.audio_backend || "librespot";
  const pinnedPlaylists = settings.pinned_playlists || [];
  const activeContextUri = optimisticContextUri ?? contextUri;
  const positionMs = clock.positionMs;
  const durationSec = Math.floor(durationMs / 1000);
  const positionSec = Math.floor(positionMs / 1000);

  const renderOpenFullScreenButton = () => (
    <PanelSectionRow>
      <ButtonItem onClick={openExpandedView}>
        Open Deckify (Full Screen)
      </ButtonItem>
    </PanelSectionRow>
  );

  const renderEngineToggle = () => (
    <PanelSectionRow>
      <ToggleField
        label={activeBackend === "spotify_client" ? "Spotify Client" : "librespot Engine"}
        description={
          running
            ? `Running${audioStreamInfo?.format_label ? ` · ${audioStreamInfo.format_label}` : ""}`
            : "Stopped"
        }
        checked={running}
        disabled={toggling}
        onChange={handleToggleEngine}
      />
    </PanelSectionRow>
  );

  const renderTravelModeToggle = () => (
    <PanelSectionRow>
      <ToggleField
        label={t("settings.travelMode")}
        description="Filter library to locally downloaded content"
        checked={travelModeEnabled}
        onChange={async (val) => {
          setTravelModeEnabled(val);
          try {
            const res = await backendSetTravelMode(val, true);
            if (!res?.ok) {
              setTravelModeEnabled((prev) => !prev);
            }
          } catch {
            setTravelModeEnabled((prev) => !prev);
          }
        }}
      />
    </PanelSectionRow>
  );

  const handleSyncOutboxNow = async () => {
    if (outboxBusy) return;
    setOutboxBusy(true);
    try {
      const res = await backendReplayOfflineMutations();
      await refreshOutboxState();
      if (res?.ok) {
        toaster.toast({
          title: "Deckify",
          body: `Synced ${res.replayed ?? 0} change(s)`,
          duration: 3000,
        });
      } else if (res?.error) {
        toaster.toast({ title: "Deckify", body: res.error, duration: 3500 });
      }
    } catch {
      toaster.toast({ title: "Deckify", body: "Offline sync failed", duration: 3000 });
    } finally {
      setOutboxBusy(false);
    }
  };

  const handleClearOutbox = async () => {
    if (outboxBusy) return;
    setOutboxBusy(true);
    try {
      await backendClearOfflineOutbox(null);
      await refreshOutboxState();
    } catch {
      toaster.toast({ title: "Deckify", body: "Failed to clear offline queue", duration: 3000 });
    } finally {
      setOutboxBusy(false);
    }
  };

  const renderOfflineOutboxSection = () =>
    outboxPendingCount > 0 || outboxFailedCount > 0 ? (
      <PanelSectionRow>
        <div
          data-testid="qam-offline-outbox"
          style={{
            padding: "10px 12px",
            borderRadius: 8,
            background: "rgba(255, 255, 255, 0.06)",
            border: outboxFailedCount > 0
              ? "1px solid rgba(229, 72, 77, 0.45)"
              : "1px solid rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.35)",
            display: "flex",
            flexDirection: "column",
            gap: 8,
            width: "100%",
          }}
        >
          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--deckify-accent, #1DB954)" }}>
            {t("settings.offlineQueueTitle")}
          </div>
          <div style={{ fontSize: 12, opacity: 0.85 }}>
            {outboxFailedCount > 0
              ? t("settings.offlineQueueFailedError", { count: outboxFailedCount })
              : t("settings.offlineQueuePendingSummary", { count: outboxPendingCount })}
          </div>
          <Focusable flow-children="horizontal" style={{ display: "flex", gap: 8, width: "100%" }}>
            <DialogButton
              data-testid="qam-outbox-sync-btn"
              disabled={outboxBusy || outboxPendingCount === 0}
              onClick={() => void handleSyncOutboxNow()}
              style={{
                flex: 1,
                minHeight: 38,
                fontSize: 12,
                fontWeight: 700,
                color: "var(--deckify-accent, #1DB954)",
              }}
            >
              {outboxBusy ? t("settings.offlineQueueSyncing") : t("settings.offlineQueueSyncNow")}
            </DialogButton>
            <DialogButton
              data-testid="qam-outbox-clear-btn"
              disabled={outboxBusy}
              onClick={() => void handleClearOutbox()}
              style={{
                minWidth: "auto",
                minHeight: 38,
                padding: "0 12px",
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {t("settings.offlineQueueClear")}
            </DialogButton>
          </Focusable>
        </div>
      </PanelSectionRow>
    ) : null;

  const currentTvOverride: TvLayoutOverride =
    settings.tv_layout_override === "tv" || settings.tv_layout_override === "handheld"
      ? settings.tv_layout_override
      : "auto";

  const renderTvLayoutOverride = () => (
    <PanelSectionRow>
      <div data-testid="qam-tv-layout-override" style={{ width: "100%", display: "flex", flexDirection: "column", gap: 6 }}>
        <div style={{ fontSize: 13, fontWeight: 600 }}>{t("qam.tvLayoutOverride")}</div>
        <Focusable flow-children="horizontal" style={{ display: "flex", gap: 6, width: "100%" }}>
          {(
            [
              { id: "auto", label: t("qam.tvLayoutAuto") },
              { id: "tv", label: t("qam.tvLayoutTv") },
              { id: "handheld", label: t("qam.tvLayoutHandheld") },
            ] as Array<{ id: TvLayoutOverride; label: string }>
          ).map((opt) => {
            const active = currentTvOverride === opt.id;
            return (
              <DialogButton
                key={opt.id}
                data-testid={`qam-tv-override-${opt.id}`}
                onClick={async () => {
                  setSettings((prev) => ({ ...prev, tv_layout_override: opt.id }));
                  await backendSetSetting("tv_layout_override", opt.id);
                }}
                style={{
                  flex: 1,
                  minWidth: "auto",
                  minHeight: 36,
                  padding: "4px 8px",
                  fontSize: 11,
                  fontWeight: 700,
                  background: active ? "var(--deckify-accent, #1DB954)" : "rgba(255,255,255,0.08)",
                  color: active ? "#000" : "#fff",
                }}
              >
                {opt.label}
              </DialogButton>
            );
          })}
        </Focusable>
      </div>
    </PanelSectionRow>
  );

  const renderBindButton = () =>
    activeGameAppId !== null ? (
      <PanelSectionRow>
        <ButtonItem onClick={handleQuickBind}>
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

  const renderDeviceDropdown = () =>
    devices.length > 0 ? (
      <PanelSectionRow>
        <DropdownItem
          label="Playback Device"
          rgOptions={devices.map((d) => ({
            data: d.id,
            label: `${d.name}${d.is_active ? " (Active)" : ""}`,
          }))}
          selectedOption={activeDeviceId || devices.find((d) => d.is_active)?.id || devices[0]?.id}
          onChange={handleTransfer}
        />
      </PanelSectionRow>
    ) : null;

  const renderOverlayControls = () => (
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

      {settings.overlay_enabled && (() => {
        const autoHideSec = settings.overlay_autohide_duration_s ?? 6;
        return (
          <>
            <PanelSectionRow>
              <DropdownItem
                label="Overlay Position"
                rgOptions={(
                  SETTINGS_META["overlay.overlay_position"]?.options ?? [
                    "top-left",
                    "top-right",
                    "bottom-left",
                    "bottom-right",
                  ]
                ).map((pos) => ({
                  data: pos,
                  label:
                    (
                      {
                        "top-left": "Top Left",
                        "top-right": "Top Right",
                        "bottom-left": "Bottom Left",
                        "bottom-right": "Bottom Right",
                      } as Record<string, string>
                    )[pos] ?? pos,
                }))}
                selectedOption={
                  settings.overlay_position ||
                  (SETTINGS_META["overlay.overlay_position"]?.default as string) ||
                  "top-right"
                }
                onChange={async (opt) => {
                  setSettings((prev) => ({
                    ...prev,
                    overlay_position: opt.data,
                  }));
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
                  setSettings((prev) => ({
                    ...prev,
                    overlay_autohide: val,
                  }));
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
                  setSettings((prev) => ({
                    ...prev,
                    overlay_show_progress: val,
                  }));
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
                  setSettings((prev) => ({
                    ...prev,
                    overlay_lyrics_enabled: val,
                  }));
                  await backendSetSetting("overlay_lyrics_enabled", val);
                }}
              />
            </PanelSectionRow>
          </>
        );
      })()}
    </>
  );

  const { accent, animationsSuspended } = useAccentTheme();
  const qamRootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    return registerThemeDocument(qamRootRef.current?.ownerDocument);
  }, []);

  const { t } = useTranslation();

  return (
    <div
      ref={qamRootRef}
      data-deckify-qam-root="true"
      style={{ display: "contents", ...getSemanticThemeVars(), ...getThemeCssVars(accent, animationsSuspended) }}
    >
      <DeckifyErrorBoundary
        mode="card"
        label="Deckify"
        tryAgainLabel={t("common.tryAgain")}
        errorMessage={t("common.errorLoadSection")}
      >
      <PanelSection title="Deckify">
        {(isDegradedFsmState(fsmState) || (deviceScope === "remote" && Boolean(remoteDeviceName))) && (
          <>
            <PanelSectionRow>
              <PlaybackStatusPill
                state={fsmState}
                reason={fsmReason}
                deviceScope={deviceScope}
                deviceName={remoteDeviceName}
                onRetry={() => {
                  if (activeBackend === "spotify_client" || fsmState === "offline") {
                    void refreshStatus();
                  } else {
                    void handleToggleEngine(true);
                  }
                }}
                compact
              />
            </PanelSectionRow>
            {!isDegradedFsmState(fsmState) && deviceScope === "remote" && Boolean(remoteDeviceName) && (
              <PanelSectionRow>
                <Focusable
                  flow-children="horizontal"
                  style={{ display: "flex", alignItems: "center", width: "100%" }}
                >
                  <DialogButton
                    data-testid="qam-switch-to-deck-btn"
                    aria-label={t("qam.switchToDeck")}
                    disabled={switchingToDeck}
                    onClick={() => {
                      void handleSwitchToDeck();
                    }}
                    style={{
                      minHeight: 44,
                      width: "100%",
                      fontSize: 12,
                      fontWeight: 700,
                      lineHeight: 1.5,
                      border: "1px solid var(--deckify-accent, #1DB954)",
                      background: "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.16)",
                    }}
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

        {/* QR Code login prompt if not authenticated */}
        {(!authenticated || needsReauth) && (
          <PanelSectionRow>
            <div style={{ padding: "8px 0", textAlign: "center" }}>
              <p style={{ fontSize: 12, opacity: 0.8, marginBottom: 8 }}>
                {needsReauth ? "Session expired. Scan QR to reconnect:" : "Log in with Spotify on mobile:"}
              </p>
              {qrUrl ? (
                <div style={{ display: "inline-block", padding: 8, background: "#fff", borderRadius: 8 }}>
                  <QRCodeSVG value={qrUrl} size={140} />
                </div>
              ) : (
                <ButtonItem onClick={handleStartLogin}>Show Login QR Code</ButtonItem>
              )}
            </div>
          </PanelSectionRow>
        )}

        {/* Conditional Held Bookmark Prompt (D-09: compact when no bookmark is held) */}
        {resilienceStatus?.held_bookmark && settings.resilience_prompt_held_enabled !== false && (
          <PanelSectionRow>
            <ButtonItem
              description={
                resilienceStatus.held_bookmark.track_name
                  ? `${resilienceStatus.held_bookmark.track_name}${resilienceStatus.held_bookmark.artist ? ` — ${resilienceStatus.held_bookmark.artist}` : ""}`
                  : resilienceStatus.held_reason === "remote_active"
                  ? "Yielded to active remote device"
                  : "Saved playback bookmark"
              }
              onClick={handleRestoreBookmark}
            >
              Resume Bookmark
            </ButtonItem>
          </PanelSectionRow>
        )}

        {/* Eco-Sleep Active Banner (ECO-01) */}
        {isFeatureActive(featureStatuses, "eco") && ecoStatus?.engine_sleeping && (
          <PanelSectionRow>
            <div
              style={{
                padding: "12px 16px",
                borderRadius: 8,
                background: "rgba(255, 255, 255, 0.06)",
                border: "1px solid rgba(255, 193, 7, 0.35)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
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
                onClick={handleWakeAndPlay}
                style={{
                  minHeight: 44,
                  display: "inline-flex",
                  alignItems: "center",
                  justifyContent: "center",
                  gap: 8,
                  fontSize: 12,
                  fontWeight: 700,
                  color: "var(--deckify-accent, #1DB954)",
                }}
              >
                <FaPlay size={12} />
                <span>Wake &amp; Play</span>
              </DialogButton>
            </div>
          </PanelSectionRow>
        )}

        {renderOfflineOutboxSection()}

        {/* Primary Top Zone: Compact Mini-Player */}
        {trackMeta?.name && (
          <>
            <PanelSectionRow>
              <Field
                label={trackMeta.name}
                description={`${trackMeta.artist || "Unknown"}${trackMeta.album ? ` — ${trackMeta.album}` : ""}`}
                icon={
                  trackMeta.artwork_url || trackMeta.image_url ? (
                    <DeckifyImage
                      src={trackMeta.artwork_url || trackMeta.image_url!}
                      width={38}
                      height={38}
                      style={{ borderRadius: 4, objectFit: "cover" }}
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

            {durationSec <= 0 && trackMeta?.media_type === "dj_interlude" && (
              <PanelSectionRow>
                <div style={{ width: "100%", padding: "4px 0" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", fontSize: 11, opacity: 0.7, marginBottom: 4 }}>
                    <span>{formatMs(clock.positionMs)}</span>
                    <span>DJ X</span>
                  </div>
                  <div style={{ width: "100%", height: 4, borderRadius: 2, background: "rgba(255, 255, 255, 0.2)", overflow: "hidden" }}>
                    <div
                      style={{
                        width: `${Math.min(100, Math.max(8, (clock.positionMs / 25000) * 100))}%`,
                        height: "100%",
                        background: "var(--deckify-accent, #1DB954)",
                        borderRadius: 2,
                        transition: "width 0.25s linear",
                      }}
                    />
                  </div>
                </div>
              </PanelSectionRow>
            )}
            {durationSec > 0 && (
              <PanelSectionRow>
                <div style={{ width: "100%" }}>
                  <SliderField
                    label={`${formatMs(clock.positionMs)} / ${formatMs(durationMs)}`}
                    value={positionSec}
                    min={0}
                    max={durationSec}
                    step={1}
                    onChange={handleSeek}
                  />
                  {isPodcast && (
                    <Focusable flow-children="horizontal" style={{ display: "flex", justifyContent: "center", gap: 10, marginTop: 4 }}>
                      <DialogButton style={{ minWidth: "auto", padding: "4px 10px", fontSize: 11 }} onClick={() => handleSeekDelta(-15)}>
                        -15s
                      </DialogButton>
                      <DialogButton
                        style={{
                          width: "auto",
                          minWidth: "auto",
                          minHeight: 36,
                          padding: "4px 8px",
                          fontSize: 12,
                          fontWeight: 700,
                          ...(playbackSpeed !== 1.0
                            ? {
                                color: "var(--deckify-accent, #1DB954)",
                                border: "1px solid var(--deckify-accent, #1DB954)",
                              }
                            : {}),
                        }}
                        onClick={handleCycleSpeed}
                      >
                        {formatPlaybackSpeed(playbackSpeed)}
                      </DialogButton>
                      <DialogButton style={{ minWidth: "auto", padding: "4px 10px", fontSize: 11 }} onClick={() => handleSeekDelta(15)}>
                        +15s
                      </DialogButton>
                    </Focusable>
                  )}
                </div>
              </PanelSectionRow>
            )}

            {/* Transport controls */}
            <PanelSectionRow>
              <Focusable
                style={{ display: "flex", justifyContent: "center", gap: 8, alignItems: "center", width: "100%" }}
                flow-children="horizontal"
              >
                <DialogButton
                  aria-label="Shuffle"
                  style={{ minWidth: "auto", padding: "8px 11px", color: shuffleState ? "var(--deckify-accent, #1DB954)" : undefined }}
                  onClick={(e: any) => {
                    e?.currentTarget?.blur?.();
                    handleToggleShuffle();
                  }}
                >
                  <FaRandom />
                </DialogButton>
                <DialogButton
                  aria-label="Previous"
                  style={{ minWidth: "auto", padding: "10px 14px" }}
                  onClick={(e: any) => {
                    e?.currentTarget?.blur?.();
                    handlePrev();
                  }}
                >
                  <FaStepBackward />
                </DialogButton>
                <DialogButton
                  aria-label={isPlaying ? "Pause" : "Play"}
                  style={{ minWidth: "auto", padding: "10px 18px", color: "var(--deckify-accent, #1DB954)" }}
                  onClick={(e: any) => {
                    e?.currentTarget?.blur?.();
                    handlePlayPause();
                  }}
                >
                  {isPlaying ? <FaPause /> : <FaPlay />}
                </DialogButton>
                <DialogButton
                  aria-label="Next"
                  style={{ minWidth: "auto", padding: "10px 14px" }}
                  onClick={(e: any) => {
                    e?.currentTarget?.blur?.();
                    handleNext();
                  }}
                >
                  <FaStepForward />
                </DialogButton>
                <DialogButton
                  aria-label="Repeat"
                  style={{ minWidth: "auto", padding: "8px 11px", color: repeatState !== "off" ? "var(--deckify-accent, #1DB954)" : undefined }}
                  onClick={(e: any) => {
                    e?.currentTarget?.blur?.();
                    handleCycleRepeat();
                  }}
                >
                  <FaRedo />
                  {repeatState === "track" && <span style={{ fontSize: 9, fontWeight: 700, marginLeft: 2 }}>1</span>}
                </DialogButton>
                <DialogButton
                  aria-label={isLiked ? "Unlike" : "Like"}
                  style={{ minWidth: "auto", padding: "8px 11px", color: isLiked ? "var(--deckify-accent, #1DB954)" : undefined }}
                  onClick={(e: any) => {
                    e?.currentTarget?.blur?.();
                    handleToggleLike();
                  }}
                >
                  {isLiked ? <FaHeart /> : <FaRegHeart />}
                </DialogButton>
              </Focusable>
            </PanelSectionRow>
          </>
        )}

        {authenticated && !needsReauth && !trackMeta?.name && (
          <PanelSectionRow>
            <div style={{ padding: "8px 12px", borderRadius: 8, background: "rgba(255, 255, 255, 0.06)" }}>
              <div style={{ fontSize: 16, fontWeight: 700, lineHeight: 1.2, marginBottom: 4 }}>
                Playback Idle
              </div>
              <div style={{ fontSize: 14, fontWeight: 400, lineHeight: 1.5, opacity: 0.75 }}>
                Start playing on Spotify or pick a pinned playlist below to begin.
              </div>
            </div>
          </PanelSectionRow>
        )}

        {/* Pinned Playlist Pills Strip (directly below Transport Controls; hidden when 0 pinned) */}
        {pinnedPlaylists.length > 0 && (
          <PanelSectionRow>
            <Focusable
              flow-children="horizontal"
              style={{
                display: "flex",
                alignItems: "center",
                gap: 8,
                overflowX: "auto",
                padding: "4px 4px",
                width: "100%",
              }}
            >
              {pinnedPlaylists.map((pill) => {
                const isActive = activeContextUri === pill.uri;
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
                    isActive={isActive}
                    fallbackIcon={fallbackIcon}
                    onClick={() => handleQuickPlayPinned(pill)}
                  />
                );
              })}
            </Focusable>
          </PanelSectionRow>
        )}

        {/* Secondary Zone */}
        <DeckifyErrorBoundary
          mode="card"
          label={t("qam.quickActions")}
          tryAgainLabel={t("common.tryAgain")}
          errorMessage={t("common.errorLoadSection")}
        >
        {trackMeta?.name ? (
          <>
            {/* Volume slider */}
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
                onChange={handleVolumeChange}
              />
            </PanelSectionRow>

            {renderBindButton()}
            {renderTravelModeToggle()}

            {/* Collapsible Controls & Settings */}
            <PanelSectionRow>
              <ButtonItem onClick={() => setControlsExpanded((prev) => !prev)}>
                <span
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 8,
                    fontSize: 12,
                    fontWeight: 700,
                  }}
                >
                  {controlsExpanded ? <FaChevronDown size={11} /> : <FaChevronRight size={11} />}
                  <span>Controls &amp; Settings</span>
                </span>
              </ButtonItem>
            </PanelSectionRow>

            {controlsExpanded && (
              <>
                {renderDeviceDropdown()}
                {renderTvLayoutOverride()}
                {renderOverlayControls()}
                {renderEngineToggle()}
                {renderOpenFullScreenButton()}
              </>
            )}
          </>
        ) : (
          <>
            {renderOpenFullScreenButton()}
            {renderEngineToggle()}
            {renderTravelModeToggle()}
            {renderTvLayoutOverride()}
            {renderBindButton()}
            {renderDeviceDropdown()}
            {renderOverlayControls()}
          </>
        )}
        </DeckifyErrorBoundary>
      </PanelSection>
      </DeckifyErrorBoundary>
    </div>
  );
};
