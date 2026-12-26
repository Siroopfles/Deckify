import { useEffect, useState, useRef, FC } from "react";
import { addEventListener, removeEventListener } from "@decky/api";
import { dispatchNotification } from "../../core/notifications";
import { DeckifyOverlay } from "./DeckifyOverlay";
import { PocketModeOverlay } from "./PocketModeOverlay";
import { SilentBanner } from "./SilentBanner";
import { parseLrc } from "../../utils";
import { rpcClient } from "../../core/rpcClient";
import {
  backendGetLyrics,
  backendGetStatus,
  backendGetTrackLyricsOffset,
  modalOpenListeners,
  runtimeState,
  syncNotificationSettings,
  syncRuntimeStatus,
  unregisterHandle,
} from "../../core/pluginRuntime";
import type {
  EngineSettings,
  StatusResponse,
  SyncedLine,
  TrackMeta,
} from "../../contracts/types";
import { useFeatureStatuses } from "../../shared/hooks/useFeatureStatuses";
import { useTrackCanvasUrl } from "../../shared/hooks/useTrackCanvasUrl";
interface SteamOverlayWindow {
  SteamClient?: {
    Window?: {
      SetComposition?: (mode: number, rects: unknown[], flags: number) => void;
    };
    Overlay?: {
      RegisterForOverlayActivated?: (
        cb: (pid: number, appId: number, active: boolean) => void
      ) => unknown;
    };
  };
}

interface LibrespotEventPayload {
  event?: string;
  position_ms?: number;
  duration_ms?: number;
}

const setGamescopeComposition = (mode: number): void => {
  try {
    /* v8 ignore start -- SSR/non-browser window guard */
    const win = typeof window !== "undefined" ? (window as unknown as SteamOverlayWindow) : null;
    /* v8 ignore stop -- end SSR/non-browser window guard */
    win?.SteamClient?.Window?.SetComposition?.(mode, [], 0);
  } catch (err) {
    console.debug("Deckify: SetComposition unavailable:", err);
  }
};

const OVERLAY_MUTE_DEBOUNCE_MS = 200;

interface BtAudioProfileSwitchedEvent {
  action?: "applied" | "restored" | string;
  display_name?: string;
  prefix?: string;
}

function emitBtProfileNotification(ev: BtAudioProfileSwitchedEvent): void {
  const label = ev.display_name || ev.prefix || "Bluetooth";
  const body =
    ev.action === "restored"
      ? `Audio profile restored (${label} disconnected)`
      : `Audio profile applied: ${label}`;
  dispatchNotification({
    type: "bt_profile_switch",
    key: `bt_profile:${ev.action ?? "event"}:${label}`,
    title: "Deckify",
    text: body,
    tone: ev.action === "restored" ? "neutral" : "accent",
    duration: 3000,
    replace: true,
  });
}

const useGamescopeNotificationComposition = (anyHudVisible: boolean): void => {
  const steamOverlayActiveRef = useRef<boolean>(false);
  const muteTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const anyHudVisibleRef = useRef<boolean>(anyHudVisible);
  anyHudVisibleRef.current = anyHudVisible;

  useEffect(() => {
    let handle: unknown = null;
    const clearMuteTimer = () => {
      if (muteTimerRef.current !== null) {
        clearTimeout(muteTimerRef.current);
        muteTimerRef.current = null;
      }
    };
    try {
      /* v8 ignore start -- SSR/non-browser window guard */
      const win = typeof window !== "undefined" ? (window as unknown as SteamOverlayWindow) : null;
      /* v8 ignore stop -- end SSR/non-browser window guard */
      const reg = win?.SteamClient?.Overlay?.RegisterForOverlayActivated;
      if (typeof reg === "function") {
        handle = reg((_pid: number, _appId: number, active: boolean) => {
          const isActive = Boolean(active);
          steamOverlayActiveRef.current = isActive;
          clearMuteTimer();
          if (isActive) {
            muteTimerRef.current = setTimeout(() => {
              muteTimerRef.current = null;
              if (!(runtimeState.bigOpen || runtimeState.qamOpen)) {
                void Promise.resolve(rpcClient.setOverlayMuted(true)).catch(() => {});
              }
            }, OVERLAY_MUTE_DEBOUNCE_MS);
          } else {
            void Promise.resolve(rpcClient.setOverlayMuted(false)).catch(() => {});
            if (anyHudVisibleRef.current) {
              setGamescopeComposition(1);
            }
          }
        });
      }
    } catch (err) {
      console.debug("Deckify: RegisterForOverlayActivated unavailable:", err);
    }
    return () => {
      clearMuteTimer();
      unregisterHandle(handle);
    };
  }, []);

  useEffect(() => {
    const unsubBt = addEventListener<[BtAudioProfileSwitchedEvent | null | undefined]>(
      "bt_audio_profile_switched",
      (ev) => {
        if (ev) emitBtProfileNotification(ev);
      },
    );
    return () => {
      removeEventListener("bt_audio_profile_switched", unsubBt);
    };
  }, []);

  useEffect(() => {
    if (anyHudVisible) {
      if (!steamOverlayActiveRef.current) {
        setGamescopeComposition(1);
      }
      return () => {
        if (!steamOverlayActiveRef.current) {
          setGamescopeComposition(0);
        }
      };
    }
    if (!steamOverlayActiveRef.current) {
      setGamescopeComposition(0);
    }
    return undefined;
  }, [anyHudVisible]);
};

const tvConnectedBox = { value: false };

function applyOverlayTiming(
  s: StatusResponse,
  track: TrackMeta | null,
  setters: {
    setEffectiveLatencyOffsetMs: (v: number) => void;
    setPositionMs: (v: number) => void;
    setDurationMs: (v: number) => void;
  },
): void {
  const latency =
    typeof s.effective_latency_offset_ms === "number"
      ? s.effective_latency_offset_ms
      : s.settings?.audio_latency_offset_ms;
  if (typeof latency === "number") setters.setEffectiveLatencyOffsetMs(latency);
  if (typeof s.position_ms === "number") setters.setPositionMs(s.position_ms);
  const nextDuration = typeof s.duration_ms === "number" ? s.duration_ms || track?.duration_ms || 0 : track?.duration_ms;
  if (nextDuration) setters.setDurationMs(nextDuration);
}

function applyOverlayStatusSnapshot(
  s: StatusResponse,
  setters: {
    setTrack: (t: TrackMeta) => void;
    setIsPlaying: (v: boolean) => void;
    setSettings: React.Dispatch<React.SetStateAction<EngineSettings | null>>;
    setEffectiveLatencyOffsetMs: (v: number) => void;
    setPositionMs: (v: number) => void;
    setDurationMs: (v: number) => void;
  },
): void {
  syncRuntimeStatus(s);
  const t = s.track || s.track_meta || null;
  if (t) setters.setTrack(t);
  if (typeof s.is_playing === "boolean") setters.setIsPlaying(s.is_playing);
  if (typeof s.tv_context?.is_tv_connected === "boolean") {
    tvConnectedBox.value = s.tv_context.is_tv_connected;
  }
  if (s.settings) {
    syncNotificationSettings(s.settings);
    setters.setSettings((prev) => ({ ...(prev ?? ({} as EngineSettings)), ...s.settings }));
  }
  applyOverlayTiming(s, t, setters);
}

function subscribeOverlayEvents(handlers: {
  setTrack: (t: TrackMeta) => void;
  setIsPlaying: (p: boolean) => void;
  setSettings: React.Dispatch<React.SetStateAction<EngineSettings | null>>;
  setPositionMs: (p: number) => void;
  setDurationMs: (d: number) => void;
  onEcoChange: (paused: boolean) => void;
  onVisible: () => void;
}): () => void {
  const unsubMeta = addEventListener<[TrackMeta | null | undefined]>("track_metadata", (meta) => {
    if (!meta) return;
    handlers.setTrack(meta);
    if (meta.duration_ms) handlers.setDurationMs(meta.duration_ms);
  });
  const unsubLibre = addEventListener<[LibrespotEventPayload | null | undefined]>("librespot_event", (ev) => {
    if (ev?.event === "playing") handlers.setIsPlaying(true);
    else if (ev?.event === "paused" || ev?.event === "stopped") handlers.setIsPlaying(false);
    if (typeof ev?.position_ms === "number") handlers.setPositionMs(ev.position_ms);
    if (typeof ev?.duration_ms === "number") handlers.setDurationMs(ev.duration_ms);
  });
  const unsubSettings = addEventListener<[Partial<EngineSettings> | null | undefined]>("settings_changed", (st) => {
    if (!st) return;
    syncNotificationSettings(st);
    handlers.setSettings((prev) => ({ ...(prev ?? ({} as EngineSettings)), ...st }));
  });
  const unsubEco = addEventListener<[EcoStatusPayload | null | undefined]>("eco_status_changed", (ev) => {
    if (!ev) return;
    handlers.onEcoChange(Boolean(ev.animations_suspended || ev.status === "on_battery_active"));
  });
  const handleVisibilityChange = () => {
    if (typeof document !== "undefined" && !document.hidden) handlers.onVisible();
  };
  /* v8 ignore start -- SSR/non-browser document guard */
  if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
    document.addEventListener("visibilitychange", handleVisibilityChange);
  }
  /* v8 ignore stop -- end SSR/non-browser document guard */
  return () => {
    removeEventListener("track_metadata", unsubMeta);
    removeEventListener("librespot_event", unsubLibre);
    removeEventListener("settings_changed", unsubSettings);
    removeEventListener("eco_status_changed", unsubEco);
    /* v8 ignore start -- SSR/non-browser document guard */
    if (typeof document !== "undefined" && typeof document.removeEventListener === "function") {
      document.removeEventListener("visibilitychange", handleVisibilityChange);
    }
    /* v8 ignore stop -- end SSR/non-browser document guard */
  };
}

function useOverlayStatusSync() {
  const [track, setTrack] = useState<TrackMeta | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [settings, setSettings] = useState<EngineSettings | null>(null);
  const [positionMs, setPositionMs] = useState<number>(0);
  const [durationMs, setDurationMs] = useState<number>(0);
  const [effectiveLatencyOffsetMs, setEffectiveLatencyOffsetMs] = useState<number>(0);

  useEffect(() => {
    let mounted = true;
    let inFlight = false;
    let ecoPaused = false;
    const pollStatusOnce = async () => {
      if (!mounted || inFlight || ecoPaused) return;
      if (typeof document !== "undefined" && document.hidden) return;
      inFlight = true;
      try {
        const s = await backendGetStatus();
        if (mounted && s) {
          applyOverlayStatusSnapshot(s, {
            setTrack, setIsPlaying, setSettings,
            setEffectiveLatencyOffsetMs, setPositionMs, setDurationMs,
          });
        }
      } catch (err) {
        console.debug("Deckify: overlay status poll failed:", err);
      } finally {
        inFlight = false;
      }
    };
    void pollStatusOnce();
    const cleanupEvents = subscribeOverlayEvents({
      setTrack, setIsPlaying, setSettings, setPositionMs, setDurationMs,
      onEcoChange: (paused) => { ecoPaused = paused; },
      onVisible: () => { void pollStatusOnce(); },
    });
    const poll = setInterval(() => { void pollStatusOnce(); }, 4000);
    return () => {
      mounted = false;
      clearInterval(poll);
      cleanupEvents();
    };
  }, []);

  return { track, isPlaying, settings, positionMs, durationMs, effectiveLatencyOffsetMs };
}

interface EcoStatusPayload {
  status?: string;
  animations_suspended?: boolean;
}

function useEcoActive(): boolean {
  const [ecoActive, setEcoActive] = useState<boolean>(false);
  useEffect(() => {
    const unsub = addEventListener<[EcoStatusPayload | null | undefined]>(
      "eco_status_changed",
      (ev) => {
        if (!ev) return;
        setEcoActive(Boolean(ev.animations_suspended || ev.status === "on_battery_active"));
      },
    );
    return () => {
      removeEventListener("eco_status_changed", unsub);
    };
  }, []);
  return ecoActive;
}

function useOverlayCanvasUrl(
  enabled: boolean,
  track: TrackMeta | null,
): string | null {
  const trackUri =
    track?.uri || (track?.track_id ? `spotify:track:${track.track_id}` : track?.id ? `spotify:track:${track.id}` : "");
  return useTrackCanvasUrl(enabled, trackUri);
}

function resolveDisplayMode(
  settings: EngineSettings | null,
  tvConnected: boolean,
): "compact" | "tv-corner" {
  const mode = settings?.tv_mini_hud_mode ?? "auto";
  if (mode === "on") return "tv-corner";
  if (mode === "off") return "compact";
  if (tvConnected || settings?.tv_layout_override === "tv") return "tv-corner";
  return "compact";
}

function useOverlayLyricsSync(
  overlayLyricsEnabled: boolean,
  track: TrackMeta | null,
  durationMs: number,
) {
  const [syncedLyrics, setSyncedLyrics] = useState<SyncedLine[]>([]);
  const [lyricsLoaded, setLyricsLoaded] = useState<boolean>(false);
  const [trackLyricsOffsetMs, setTrackLyricsOffsetMs] = useState<number>(0);
  const lastFetchedTrackKeyRef = useRef<string>("");
  const currentTrackKeyRef = useRef<string>("");
  const currentTrackIdRef = useRef<string>("");

  const trackId = track?.track_id || track?.id || "";
  const trackTitle = track?.name || "";
  const trackArtist = track?.artist || "";
  const trackKey = trackTitle && trackArtist ? `${trackId || trackTitle}::${trackArtist}` : "";
  currentTrackKeyRef.current = trackKey;
  currentTrackIdRef.current = trackId;

  useEffect(() => {
    const unsubOffset = addEventListener<[{ track_id?: string; offset_ms?: number }]>(
      "lyrics_offset_changed",
      (ev) => {
        if (ev && ev.track_id === currentTrackIdRef.current && typeof ev.offset_ms === "number") {
          setTrackLyricsOffsetMs(ev.offset_ms);
        }
      }
    );
    return () => removeEventListener("lyrics_offset_changed", unsubOffset);
  }, []);

  useEffect(() => {
    if (!overlayLyricsEnabled || !trackId) {
      setTrackLyricsOffsetMs(0);
      return;
    }
    const activeId = trackId;
    backendGetTrackLyricsOffset(activeId)
      .then((res) => {
        if (currentTrackIdRef.current !== activeId) return;
        setTrackLyricsOffsetMs(res?.ok && typeof res.offset_ms === "number" ? res.offset_ms : 0);
      })
      .catch(() => {
        if (currentTrackIdRef.current === activeId) setTrackLyricsOffsetMs(0);
      });
  }, [overlayLyricsEnabled, trackId]);

  useEffect(() => {
    if (!overlayLyricsEnabled || !trackTitle || !trackArtist || !trackKey) {
      if (!overlayLyricsEnabled) {
        lastFetchedTrackKeyRef.current = "";
        setSyncedLyrics([]);
        setLyricsLoaded(false);
      }
      return;
    }
    if (lastFetchedTrackKeyRef.current === trackKey) return;
    lastFetchedTrackKeyRef.current = trackKey;
    setSyncedLyrics([]);
    setLyricsLoaded(false);

    const fetchKey = trackKey;
    const dur = durationMs || track?.duration_ms || 0;
    backendGetLyrics(trackTitle, trackArtist, dur, 0, trackId)
      .then((res) => {
        if (currentTrackKeyRef.current !== fetchKey) return;
        const parsed =
          res?.ok && Array.isArray(res?.romanized_lines) && res.romanized_lines.length > 0
            ? res.romanized_lines
            : res?.ok && res?.synced_lyrics
              ? parseLrc(res.synced_lyrics)
              : [];
        setSyncedLyrics(parsed);
        setLyricsLoaded(true);
      })
      .catch(() => {
        /* v8 ignore start -- stale lyric fetch race guard */
        if (currentTrackKeyRef.current !== fetchKey) return;
        /* v8 ignore stop -- end stale lyric fetch race guard */
        setSyncedLyrics([]);
        setLyricsLoaded(true);
      });
  }, [overlayLyricsEnabled, trackKey, trackId, trackTitle, trackArtist, durationMs, track?.duration_ms]);

  return { syncedLyrics, lyricsLoaded, trackLyricsOffsetMs };
}

function resolveOverlayPositionConfig(settings: EngineSettings | null) {
  const overlayPosition = settings?.overlay_position || "top-right";
  const rawToastPos = settings?.toast_position
    ? settings.toast_position.replace(/_/g, "-")
    : undefined;
  const bannerPosition =
    settings?.silent_banner_position || rawToastPos || overlayPosition;
  return { overlayPosition, bannerPosition };
}

function resolveOverlayConfig(settings: EngineSettings | null, modalOpen: boolean) {
  const overlayEnabled = Boolean(settings?.overlay_enabled);
  const { overlayPosition, bannerPosition } = resolveOverlayPositionConfig(settings);
  return {
    overlayEnabled,
    overlayPosition,
    bannerPosition,
    silentBannerEnabled: settings?.silent_banner_enabled !== false,
    visible: overlayEnabled && !modalOpen,
    autoHide: Boolean(settings?.overlay_autohide),
    autoHideDurationMs: (settings?.overlay_autohide_duration_s ?? 6) * 1000,
    showProgress: Boolean(settings?.overlay_show_progress),
    lyricsEnabled: Boolean(settings?.overlay_lyrics_enabled),
    lyricsOffsetMs: settings?.overlay_lyrics_offset_ms ?? 0,
    romanizeOverlayEnabled: Boolean(settings?.romanize_overlay_enabled),
    romanizeDisplayStyle: settings?.romanize_display_style || ("dual" as const),
  };
}

function usePocketModeState() {
  const [pocketModeActive, setPocketModeActive] = useState<boolean>(false);

  useEffect(() => {
    const onPocketToggle = () => {
      setPocketModeActive((prev) => {
        const next = !prev;
        if (next) {
          void Promise.resolve(rpcClient.enterPocketMode(false)).catch(() => {});
        } else {
          void Promise.resolve(rpcClient.exitPocketMode()).catch(() => {});
        }
        return next;
      });
    };
    /* v8 ignore start -- SSR/non-browser window guard */
    if (typeof window !== "undefined") {
      window.addEventListener("deckify:pocket_mode_toggle", onPocketToggle);
    }
    /* v8 ignore stop -- end SSR/non-browser window guard */
    const unsubPocket = addEventListener<[{ active?: boolean } | null | undefined]>(
      "pocket_mode_changed",
      (ev) => {
        if (ev && typeof ev.active === "boolean") {
          setPocketModeActive(ev.active);
        }
      },
    );
    return () => {
      /* v8 ignore start -- SSR/non-browser window guard */
      if (typeof window !== "undefined") {
        window.removeEventListener("deckify:pocket_mode_toggle", onPocketToggle);
      }
      /* v8 ignore stop -- end SSR/non-browser window guard */
      removeEventListener("pocket_mode_changed", unsubPocket);
    };
  }, []);

  const unlockPocketMode = () => {
    setPocketModeActive(false);
    void Promise.resolve(rpcClient.exitPocketMode()).catch(() => {});
  };

  return { pocketModeActive, unlockPocketMode };
}

export const DeckifyOverlayWrapper: FC = () => {
  const { track, isPlaying, settings, positionMs, durationMs, effectiveLatencyOffsetMs } = useOverlayStatusSync();
  const [modalOpen, setModalOpen] = useState<boolean>(runtimeState.bigOpen);
  const [bannerVisible, setBannerVisible] = useState<boolean>(false);
  const [overlayVisible, setOverlayVisible] = useState<boolean>(false);
  const { featureStatuses } = useFeatureStatuses();

  useEffect(() => {
    const listener = (open: boolean) => setModalOpen(open);
    modalOpenListeners.add(listener);
    setModalOpen(runtimeState.bigOpen);
    return () => {
      modalOpenListeners.delete(listener);
    };
  }, []);

  const cfg = resolveOverlayConfig(settings, modalOpen);
  const { syncedLyrics, lyricsLoaded, trackLyricsOffsetMs } = useOverlayLyricsSync(
    cfg.overlayEnabled && cfg.lyricsEnabled,
    track,
    durationMs,
  );
  const { pocketModeActive, unlockPocketMode } = usePocketModeState();
  const hudVisible = cfg.visible && Boolean(track?.name);
  const anyHudVisible =
    ((bannerVisible || (cfg.overlayEnabled && overlayVisible)) && !modalOpen) || pocketModeActive;

  useGamescopeNotificationComposition(anyHudVisible);

  // Phase 44 hooks placed after existing hooks to preserve slot stability
  const ecoActive = useEcoActive();
  const displayMode = resolveDisplayMode(settings, tvConnectedBox.value);
  const alwaysVisible = Boolean(settings?.tv_mini_hud_always_visible);
  const canvasOverlayEnabled = Boolean(
    settings?.canvas_enabled && settings?.canvas_overlay_enabled && !ecoActive,
  );
  const canvasUrl = useOverlayCanvasUrl(canvasOverlayEnabled, track);

  return (
    <>
      {cfg.overlayEnabled ? (
        <DeckifyOverlay
          track={track}
          isPlaying={isPlaying}
          position={cfg.overlayPosition}
          visible={cfg.visible}
          autoHide={cfg.autoHide}
          autoHideDurationMs={cfg.autoHideDurationMs}
          showProgress={cfg.showProgress}
          positionMs={positionMs}
          durationMs={durationMs}
          lyricsEnabled={cfg.lyricsEnabled}
          lyricsOffsetMs={cfg.lyricsOffsetMs}
          trackLyricsOffsetMs={trackLyricsOffsetMs}
          sinkLatencyOffsetMs={effectiveLatencyOffsetMs}
          romanizeOverlayEnabled={cfg.romanizeOverlayEnabled}
          romanizeDisplayStyle={cfg.romanizeDisplayStyle}
          syncedLyrics={syncedLyrics}
          lyricsLoaded={lyricsLoaded}
          onVisibilityChange={setOverlayVisible}
          featureStatuses={featureStatuses}
          displayMode={displayMode}
          alwaysVisible={alwaysVisible}
          canvasUrl={canvasUrl}
          ecoActive={ecoActive}
        />
      ) : null}
      <SilentBanner
        enabled={cfg.silentBannerEnabled}
        position={cfg.bannerPosition}
        hudVisible={hudVisible}
        hudPosition={cfg.overlayPosition}
        onVisibilityChange={setBannerVisible}
      />
      <PocketModeOverlay
        active={pocketModeActive}
        onUnlock={unlockPocketMode}
      />
    </>
  );
};
