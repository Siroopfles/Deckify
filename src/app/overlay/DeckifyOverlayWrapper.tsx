import { useEffect, useState, useRef, FC } from "react";
import { addEventListener, removeEventListener } from "@decky/api";
import { DeckifyOverlay } from "../../components/DeckifyOverlay";
import { SilentBanner } from "./SilentBanner";
import { parseLrc } from "../../utils";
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
const setGamescopeComposition = (mode: number): void => {
  try {
    const win = typeof window !== "undefined" ? (window as any) : null;
    win?.SteamClient?.Window?.SetComposition?.(mode, [], 0);
  } catch {}
};

const useGamescopeNotificationComposition = (anyHudVisible: boolean): void => {
  const steamOverlayActiveRef = useRef<boolean>(false);
  const anyHudVisibleRef = useRef<boolean>(anyHudVisible);
  anyHudVisibleRef.current = anyHudVisible;

  useEffect(() => {
    let handle: unknown = null;
    try {
      const win = typeof window !== "undefined" ? (window as any) : null;
      const reg = win?.SteamClient?.Overlay?.RegisterForOverlayActivated;
      if (typeof reg === "function") {
        handle = reg((_pid: number, _appId: number, active: boolean) => {
          steamOverlayActiveRef.current = Boolean(active);
          if (!active && anyHudVisibleRef.current) {
            setGamescopeComposition(1);
          }
        });
      }
    } catch {}
    return () => {
      unregisterHandle(handle);
    };
  }, []);

  useEffect(() => {
    if (anyHudVisible) {
      if (!steamOverlayActiveRef.current) {
        setGamescopeComposition(1);
      }
      const interval = setInterval(() => {
        if (!steamOverlayActiveRef.current) {
          setGamescopeComposition(1);
        }
      }, 500);
      return () => {
        clearInterval(interval);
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

export const DeckifyOverlayWrapper: FC = () => {
  const [track, setTrack] = useState<TrackMeta | null>(null);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [settings, setSettings] = useState<EngineSettings | null>(null);
  const [positionMs, setPositionMs] = useState<number>(0);
  const [durationMs, setDurationMs] = useState<number>(0);
  const [modalOpen, setModalOpen] = useState<boolean>(runtimeState.bigOpen);
  const [syncedLyrics, setSyncedLyrics] = useState<SyncedLine[]>([]);
  const [lyricsLoaded, setLyricsLoaded] = useState<boolean>(false);
  const [trackLyricsOffsetMs, setTrackLyricsOffsetMs] = useState<number>(0);
  const [bannerVisible, setBannerVisible] = useState<boolean>(false);
  const [overlayVisible, setOverlayVisible] = useState<boolean>(false);
  const { featureStatuses } = useFeatureStatuses();
  const lastFetchedTrackKeyRef = useRef<string>("");
  const currentTrackKeyRef = useRef<string>("");
  const currentTrackIdRef = useRef<string>("");

  useEffect(() => {
    const listener = (open: boolean) => setModalOpen(open);
    modalOpenListeners.add(listener);
    setModalOpen(runtimeState.bigOpen);
    return () => {
      modalOpenListeners.delete(listener);
    };
  }, []);

  useEffect(() => {
    let mounted = true;

    const syncStatus = (s: StatusResponse | null) => {
      if (!mounted || !s) return;
      syncRuntimeStatus(s);
      const t = s.track || s.track_meta || null;
      if (t) setTrack(t);
      if (typeof s.is_playing === "boolean") setIsPlaying(s.is_playing);
      if (s.settings) {
        syncNotificationSettings(s.settings);
        setSettings((prev) => ({ ...(prev ?? ({} as EngineSettings)), ...s.settings }));
      }
      if (typeof s.position_ms === "number") setPositionMs(s.position_ms);
      if (typeof s.duration_ms === "number") {
        setDurationMs(s.duration_ms || t?.duration_ms || 0);
      } else if (t?.duration_ms) {
        setDurationMs(t.duration_ms);
      }
    };

    backendGetStatus()
      .then(syncStatus)
      .catch(() => {});

    const unsubMeta = addEventListener<[any]>("track_metadata", (meta: any) => {
      if (meta) {
        setTrack(meta);
        if (meta.duration_ms) setDurationMs(meta.duration_ms);
      }
    });
    const unsubLibre = addEventListener<[any]>("librespot_event", (ev: any) => {
      if (ev?.event === "playing") setIsPlaying(true);
      else if (ev?.event === "paused" || ev?.event === "stopped") setIsPlaying(false);
      if (typeof ev?.position_ms === "number") setPositionMs(ev.position_ms);
      if (typeof ev?.duration_ms === "number") setDurationMs(ev.duration_ms);
    });
    const unsubSettings = addEventListener<[any]>("settings_changed", (st: any) => {
      if (st) {
        syncNotificationSettings(st);
        setSettings((prev) => ({ ...(prev ?? ({} as EngineSettings)), ...st }));
      }
    });

    const poll = setInterval(async () => {
      try {
        const s = await backendGetStatus();
        syncStatus(s);
      } catch {}
    }, 4000);

    return () => {
      mounted = false;
      clearInterval(poll);
      removeEventListener("track_metadata", unsubMeta);
      removeEventListener("librespot_event", unsubLibre);
      removeEventListener("settings_changed", unsubSettings);
    };
  }, []);

  const overlayLyricsEnabled = Boolean(
    settings?.overlay_enabled && settings?.overlay_lyrics_enabled
  );
  const trackId = track?.track_id || track?.id || "";
  const trackTitle = track?.name || "";
  const trackArtist = track?.artist || "";
  const trackKey =
    trackTitle && trackArtist
      ? `${trackId || trackTitle}::${trackArtist}`
      : "";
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
    return () => {
      removeEventListener("lyrics_offset_changed", unsubOffset);
    };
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
        if (res?.ok && typeof res.offset_ms === "number") {
          setTrackLyricsOffsetMs(res.offset_ms);
        } else {
          setTrackLyricsOffsetMs(0);
        }
      })
      .catch(() => {
        if (currentTrackIdRef.current === activeId) {
          setTrackLyricsOffsetMs(0);
        }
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

    if (lastFetchedTrackKeyRef.current === trackKey) {
      return;
    }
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
        if (currentTrackKeyRef.current !== fetchKey) return;
        setSyncedLyrics([]);
        setLyricsLoaded(true);
      });
  }, [overlayLyricsEnabled, trackKey, trackId, trackTitle, trackArtist, durationMs, track?.duration_ms]);

  const overlayEnabled = Boolean(settings?.overlay_enabled);
  const hudVisible = overlayEnabled && !modalOpen && Boolean(track?.name);
  const bannerPosition =
    settings?.silent_banner_position || settings?.toast_position || settings?.overlay_position || "top-right";
  const anyHudVisible = (bannerVisible || (overlayEnabled && overlayVisible)) && !modalOpen;

  useGamescopeNotificationComposition(anyHudVisible);

  return (
    <>
      {overlayEnabled ? (
        <DeckifyOverlay
          track={track}
          isPlaying={isPlaying}
          position={settings?.overlay_position || "top-right"}
          visible={overlayEnabled && !modalOpen}
          autoHide={Boolean(settings?.overlay_autohide)}
          autoHideDurationMs={(settings?.overlay_autohide_duration_s ?? 6) * 1000}
          showProgress={Boolean(settings?.overlay_show_progress)}
          positionMs={positionMs}
          durationMs={durationMs}
          lyricsEnabled={Boolean(settings?.overlay_lyrics_enabled)}
          lyricsOffsetMs={settings?.overlay_lyrics_offset_ms ?? 0}
          trackLyricsOffsetMs={trackLyricsOffsetMs}
          romanizeOverlayEnabled={Boolean(settings?.romanize_overlay_enabled)}
          romanizeDisplayStyle={settings?.romanize_display_style || "dual"}
          syncedLyrics={syncedLyrics}
          lyricsLoaded={lyricsLoaded}
          onVisibilityChange={setOverlayVisible}
          featureStatuses={featureStatuses}
        />
      ) : null}
      <SilentBanner
        enabled={settings?.silent_banner_enabled !== false}
        position={bannerPosition}
        hudVisible={hudVisible}
        hudPosition={settings?.overlay_position || "top-right"}
        onVisibilityChange={setBannerVisible}
      />
    </>
  );
};
