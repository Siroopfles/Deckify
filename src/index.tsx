import { useEffect, FC } from "react";
import { Navigation, Router, staticClasses } from "@decky/ui";
import { addEventListener, removeEventListener, definePlugin, routerHook } from "@decky/api";
import { FaMusic, FaSpotify } from "react-icons/fa";
import { registerSteamMenu } from "./steamMenu";
import { QuickAccessMenu } from "./app/qam/QuickAccessMenu";
import { DeckifyOverlayWrapper } from "./app/overlay/DeckifyOverlayWrapper";
import {
  applyThemeBusSync,
  backendGetStatus,
  backendHandleAppLifetimeEvent,
  backendTriggerDucking,
  openExpandedView,
  resetModuleRuntimeState,
  runtimeState,
  setActiveGameState,
  setupChordListener,
  syncLibrespotEvent,
  syncNotificationSettings,
  syncRuntimeStatus,
  handleAudioSinkEvent,
  handleOfflineOutboxReady,
  handleSteamosModeChanged,
  handleTrackMetadataNotification,
} from "./core/pluginRuntime";
import type { EcoStatusInfo, TrackMeta } from "./contracts/types";
const DeckifyRouteOpener: FC = () => {
  useEffect(() => {
    try {
      Navigation.NavigateBack();
    } catch {}
    const id = setTimeout(openExpandedView, 100);
    return () => clearTimeout(id);
  }, []);
  return null;
};

export default definePlugin(() => {
  console.log("Deckify v0.3.0 native plugin initializing");
  resetModuleRuntimeState();
  backendGetStatus().then((s) => syncRuntimeStatus(s)).catch(() => {});

  const settingsChangedSub = addEventListener<[any]>("settings_changed", (st: any) => {
    syncNotificationSettings(st);
    applyThemeBusSync();
  });
  const librespotSub = addEventListener<[any]>("librespot_event", (ev: any) => {
    syncLibrespotEvent(ev);
  });
  const ecoStatusSub = addEventListener<[unknown]>("eco_status_changed", (ev: unknown) => {
    if (ev && typeof ev === "object") {
      runtimeState.cachedAnimationsSuspended = Boolean((ev as EcoStatusInfo).animations_suspended);
      applyThemeBusSync();
    }
  });
  const audioSinkSub = addEventListener<[unknown]>("audio_sink_event", (ev: unknown) => {
    handleAudioSinkEvent(ev);
  });
  const offlineOutboxSub = addEventListener<[unknown]>("offline_outbox_ready", (ev: unknown) => {
    handleOfflineOutboxReady(ev);
  });
  const steamosModeSub = addEventListener<[unknown]>("steamos_mode_changed", (ev: unknown) => {
    handleSteamosModeChanged(ev);
  });

  // 1. Register native full-screen route
  routerHook.addRoute("/deckify", DeckifyRouteOpener);

  // 2. Mount in-game overlay as global component
  try {
    routerHook.addGlobalComponent("DeckifyOverlay", () => <DeckifyOverlayWrapper />);
  } catch (err) {
    console.warn("Could not register DeckifyOverlay global component:", err);
  }

  // 3. Patch Steam Main Menu (STEAM button) to add Spotify entry
  let menuOrder = 3;
  try {
    const rawPos = localStorage.getItem("DECKIFY_MENU_POSITION");
    if (rawPos) {
      const parsed = parseInt(rawPos, 10);
      if (parsed >= 1 && parsed <= 9) menuOrder = parsed;
    }
  } catch {}

  const unregisterMenu = registerSteamMenu({
    id: "deckify",
    label: "Spotify",
    route: "/deckify",
    icon: <FaSpotify size={18} color="var(--deckify-accent, #1DB954)" />,
    order: menuOrder,
  });

  // 4. In-Game Gamepad Chords Listener (configurable 1-4 button chords + 4s guideHeld expiry)
  const cleanupChords = setupChordListener();

  // 5. In-game track change notification (silent banner by default; Steam toast when sound enabled or silent banner disabled)
  const trackSub = addEventListener<[unknown]>("track_metadata", (meta: unknown) => {
    if (meta && typeof meta === "object") {
      const m = meta as TrackMeta;
      runtimeState.cachedArtworkUrl = m.artwork_url || m.image_url || null;
      applyThemeBusSync();
    }
    return handleTrackMetadataNotification(meta);
  });

  // 6. In-game Auto-Ducking & App Lifetime Listener (with per-game profiles)
  let activeGameAppId: number | null = null;
  let gameExitDebounceTimer: any = null;
  let appLifetimeSub: any = null;
  try {
    const rawMainAppId = (Router as any)?.MainRunningApp?.appid;
    const mainAppId = typeof rawMainAppId === "number" ? rawMainAppId : Number(rawMainAppId);
    if (Number.isFinite(mainAppId) && mainAppId > 0) {
      activeGameAppId = mainAppId;
      setActiveGameState(mainAppId);
      backendHandleAppLifetimeEvent(mainAppId, true).catch(() => {});
    }
    const gameSessions = (window as any).SteamClient?.GameSessions;
    if (gameSessions?.RegisterForAppLifetimeNotifications) {
      appLifetimeSub = gameSessions.RegisterForAppLifetimeNotifications(async (ev: any) => {
        if (!ev) return;
        const appId = ev.unAppID || ev.nAppID;
        const running = Boolean(ev.bRunning);
        if (running && appId) {
          if (gameExitDebounceTimer) {
            clearTimeout(gameExitDebounceTimer);
            gameExitDebounceTimer = null;
          }
          activeGameAppId = appId;
          setActiveGameState(appId);
          await backendHandleAppLifetimeEvent(appId, true).catch(() => {});
        } else if (!running && activeGameAppId && appId === activeGameAppId) {
          if (gameExitDebounceTimer) clearTimeout(gameExitDebounceTimer);
          await backendHandleAppLifetimeEvent(appId, false).catch(() => {});
          gameExitDebounceTimer = setTimeout(async () => {
            activeGameAppId = null;
            gameExitDebounceTimer = null;
            setActiveGameState(null);
            await backendTriggerDucking(false, "game").catch(() => {});
          }, 3000);
        }
      });
    }
  } catch (err) {
    console.debug("Deckify: AppLifetimeNotifications not available", err);
  }

  return {
    name: "Deckify",
    titleView: <div className={staticClasses.Title}>Deckify</div>,
    content: <QuickAccessMenu />,
    icon: <FaMusic />,
    onDismount() {
      console.log("Deckify dismounting");
      try {
        if (gameExitDebounceTimer) {
          clearTimeout(gameExitDebounceTimer);
          gameExitDebounceTimer = null;
        }
        if (appLifetimeSub?.unregister) {
          appLifetimeSub.unregister();
        }
        unregisterMenu();
        routerHook.removeRoute("/deckify");
        try {
          routerHook.removeGlobalComponent("DeckifyOverlay");
        } catch {}
        removeEventListener("track_metadata", trackSub);
        removeEventListener("settings_changed", settingsChangedSub);
        removeEventListener("librespot_event", librespotSub);
        removeEventListener("eco_status_changed", ecoStatusSub);
        removeEventListener("audio_sink_event", audioSinkSub);
        removeEventListener("offline_outbox_ready", offlineOutboxSub);
        removeEventListener("steamos_mode_changed", steamosModeSub);
        if (typeof cleanupChords === "function") cleanupChords();
        resetModuleRuntimeState();
      } catch (e) {
        console.warn("Deckify dismount cleanup error:", e);
      }
    },
  };
});
