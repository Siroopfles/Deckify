import { useEffect, useState, useRef, FC } from "react";
import { addEventListener, removeEventListener } from "@decky/api";
import { dispatchNotification } from "../../core/notifications";
import { DeckifyOverlay } from "./DeckifyOverlay";
import { PocketModeOverlay } from "./PocketModeOverlay";
import { SilentBanner } from "./SilentBanner";
import { parseLrc } from "../../utils";
import { matchTlyricLine, parseTlyric } from "../../features/playback/lyricsParsing";
import { rpcClient } from "../../core/rpcClient";
import { setStatusFetcher, usePlaybackStore, useSettingsStore, useStatusSync } from "../../core/stores";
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

function resolveOverlayDurationMs(
  status: StatusResponse,
  track: StatusResponse["track"] | StatusResponse["track_meta"] | null,
): number {
  const statusDur = typeof status.duration_ms === "number" ? status.duration_ms : 0;
  return statusDur || track?.duration_ms || 0;
}

function resolveOverlayLatencyMs(
  status: StatusResponse,
  settings: EngineSettings | null,
): number {
  return status.effective_latency_offset_ms ?? settings?.audio_latency_offset_ms ?? 0;
}

function deriveOverlayStatus(
  status: StatusResponse | null,
  storeSettings: Partial<EngineSettings> | null,
) {
  if (!status) {
    const settings = storeSettings as EngineSettings | null;
    return {
      track: null,
      isPlaying: false,
      settings,
      positionMs: 0,
      durationMs: 0,
      effectiveLatencyOffsetMs: settings?.audio_latency_offset_ms ?? 0,
    };
  }
  const track = status.track || status.track_meta || null;
  const settings = (storeSettings ?? status.settings ?? null) as EngineSettings | null;
  return {
    track,
    isPlaying: Boolean(status.is_playing),
    settings,
    positionMs: typeof status.position_ms === "number" ? status.position_ms : 0,
    durationMs: resolveOverlayDurationMs(status, track),
    effectiveLatencyOffsetMs: resolveOverlayLatencyMs(status, settings),
  };
}

function useOverlayStatusSync() {
  // Ensure statusSync invokes pluginRuntime.backendGetStatus (same rpcClient.getStatus in prod, mockable in legacy overlay tests).
  setStatusFetcher(backendGetStatus);
  useStatusSync();
  const status = usePlaybackStore((s) => s.status as StatusResponse | null);
  const storeSettings = useSettingsStore((s) => s.settings);

  useEffect(() => {
    if (!status) return;
    syncRuntimeStatus(status);
    if (typeof status.tv_context?.is_tv_connected === "boolean") {
      tvConnectedBox.value = status.tv_context.is_tv_connected;
    }
  }, [status]);

  useEffect(() => {
    if (storeSettings) syncNotificationSettings(storeSettings);
  }, [storeSettings]);

  return deriveOverlayStatus(status, storeSettings);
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

function parseOverlayLyricsResponse(
  res: { ok?: boolean; romanized_lines?: SyncedLine[] | null; synced_lyrics?: string | null; tlyric?: string | null } | null | undefined,
): SyncedLine[] {
  if (!res?.ok) return [];
  const parsed: SyncedLine[] = Array.isArray(res.romanized_lines) && res.romanized_lines.length > 0
    ? res.romanized_lines
    : res.synced_lyrics ? parseLrc(res.synced_lyrics) : [];
  if (typeof res.tlyric !== "string" || !res.tlyric.trim()) return parsed;
  const tlyricLines = parseTlyric(res.tlyric);
  if (tlyricLines.length === 0) return parsed;
  return parsed.map((line) => {
    const matched = matchTlyricLine(tlyricLines, line.time_ms);
    return matched ? ({ ...line, translation: matched } as SyncedLine) : line;
  });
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
    let mounted = true;
    const activeId = trackId;
    backendGetTrackLyricsOffset(activeId)
      .then((res) => {
        if (!mounted || currentTrackIdRef.current !== activeId) return;
        setTrackLyricsOffsetMs(res?.ok && typeof res.offset_ms === "number" ? res.offset_ms : 0);
      })
      .catch(() => {
        if (mounted && currentTrackIdRef.current === activeId) setTrackLyricsOffsetMs(0);
      });
    return () => { mounted = false; };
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

    let mounted = true;
    const fetchKey = trackKey;
    const durationSec = Math.round((durationMs || track?.duration_ms || 0) / 1000);
    backendGetLyrics(trackTitle, trackArtist, durationSec, 0, trackId)
      .then((res) => {
        if (!mounted || currentTrackKeyRef.current !== fetchKey) return;
        setSyncedLyrics(parseOverlayLyricsResponse(res));
        setLyricsLoaded(true);
      })
      .catch(() => {
        if (!mounted || currentTrackKeyRef.current !== fetchKey) return;
        setSyncedLyrics([]); setLyricsLoaded(true);
      });
    return () => { mounted = false; };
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
    translationOverlayEnabled: Boolean(settings?.overlay_lyrics_translation_enabled),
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
          translationOverlayEnabled={cfg.translationOverlayEnabled}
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
