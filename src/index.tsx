import { useEffect, FC } from "react";
import { Navigation, Router, staticClasses } from "@decky/ui";
import { addEventListener, removeEventListener, definePlugin, routerHook } from "@decky/api";
import { FaMusic, FaSpotify } from "react-icons/fa";
import { registerSteamMenu } from "./core/steamMenu";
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
import type { EcoStatusInfo, EngineSettings, TrackMeta } from "./contracts/types";

interface AppLifetimeEvent {
  unAppID?: number;
  nAppID?: number;
  bRunning?: boolean;
}

interface UnregisterableHandle {
  unregister?: () => void;
}

interface SteamWindowLike {
  SteamClient?: {
    GameSessions?: {
      RegisterForAppLifetimeNotifications?: (
        cb: (ev: AppLifetimeEvent | null | undefined) => void | Promise<void>
      ) => UnregisterableHandle | null;
    };
  };
}

const DeckifyRouteOpener: FC = () => {
  useEffect(() => {
    try {
      Navigation.NavigateBack();
    } catch (err) {
      console.debug("Deckify: NavigateBack unavailable:", err);
    }
    const id = setTimeout(openExpandedView, 100);
    return () => clearTimeout(id);
  }, []);
  return null;
};

function readInitialMenuOrder(): number {
  try {
    const rawPos = localStorage.getItem("DECKIFY_MENU_POSITION");
    if (rawPos) {
      const parsed = parseInt(rawPos, 10);
      if (parsed >= 1 && parsed <= 9) return parsed;
    }
  } catch (err) {
    console.debug("Deckify: DECKIFY_MENU_POSITION read failed:", err);
  }
  return 3;
}

function subscribePluginEvents() {
  const settingsChangedSub = addEventListener<[Partial<EngineSettings> | null | undefined]>(
    "settings_changed",
    (st) => {
      syncNotificationSettings(st);
      applyThemeBusSync();
    }
  );
  const librespotSub = addEventListener<[unknown]>("librespot_event", (ev) => {
    syncLibrespotEvent(ev);
  });
  const ecoStatusSub = addEventListener<[unknown]>("eco_status_changed", (ev) => {
    if (ev && typeof ev === "object") {
      runtimeState.cachedAnimationsSuspended = Boolean((ev as EcoStatusInfo).animations_suspended);
      applyThemeBusSync();
    }
  });
  const audioSinkSub = addEventListener<[unknown]>("audio_sink_event", (ev) => {
    handleAudioSinkEvent(ev);
  });
  const offlineOutboxSub = addEventListener<[unknown]>("offline_outbox_ready", (ev) => {
    handleOfflineOutboxReady(ev);
  });
  const steamosModeSub = addEventListener<[unknown]>("steamos_mode_changed", (ev) => {
    handleSteamosModeChanged(ev);
  });
  const trackSub = addEventListener<[unknown]>("track_metadata", (meta) => {
    if (meta && typeof meta === "object") {
      const m = meta as TrackMeta;
      runtimeState.cachedArtworkUrl = m.artwork_url || m.image_url || null;
      applyThemeBusSync();
    }
    return handleTrackMetadataNotification(meta);
  });

  return () => {
    removeEventListener("track_metadata", trackSub);
    removeEventListener("settings_changed", settingsChangedSub);
    removeEventListener("librespot_event", librespotSub);
    removeEventListener("eco_status_changed", ecoStatusSub);
    removeEventListener("audio_sink_event", audioSinkSub);
    removeEventListener("offline_outbox_ready", offlineOutboxSub);
    removeEventListener("steamos_mode_changed", steamosModeSub);
  };
}

function setupAppLifetimeListener(): () => void {
  let activeGameAppId: number | null = null;
  let gameExitDebounceTimer: ReturnType<typeof setTimeout> | null = null;
  let appLifetimeSub: UnregisterableHandle | null = null;

  try {
    const routerObj = Router as unknown as { MainRunningApp?: { appid?: number | string } };
    const rawMainAppId = routerObj?.MainRunningApp?.appid;
    const mainAppId = typeof rawMainAppId === "number" ? rawMainAppId : Number(rawMainAppId);
    if (Number.isFinite(mainAppId) && mainAppId > 0) {
      activeGameAppId = mainAppId;
      setActiveGameState(mainAppId);
      backendHandleAppLifetimeEvent(mainAppId, true).catch(() => {});
    }
    const gameSessions = (window as unknown as SteamWindowLike).SteamClient?.GameSessions;
    if (gameSessions?.RegisterForAppLifetimeNotifications) {
      appLifetimeSub = gameSessions.RegisterForAppLifetimeNotifications(async (ev) => {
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

  return () => {
    if (gameExitDebounceTimer) {
      clearTimeout(gameExitDebounceTimer);
      gameExitDebounceTimer = null;
    }
    appLifetimeSub?.unregister?.();
  };
}

export default definePlugin(() => {
  console.log("Deckify v0.3.0 native plugin initializing");
  resetModuleRuntimeState();
  backendGetStatus().then((s) => syncRuntimeStatus(s)).catch(() => {});

  const unsubscribeEvents = subscribePluginEvents();
  routerHook.addRoute("/deckify", DeckifyRouteOpener);

  try {
    routerHook.addGlobalComponent("DeckifyOverlay", () => <DeckifyOverlayWrapper />);
  } catch (err) {
    console.warn("Could not register DeckifyOverlay global component:", err);
  }

  const unregisterMenu = registerSteamMenu({
    id: "deckify",
    label: "Spotify",
    route: "/deckify",
    icon: <FaSpotify size={18} color="var(--deckify-accent, #1DB954)" />,
    order: readInitialMenuOrder(),
  });
  const cleanupChords = setupChordListener();
  const cleanupLifetime = setupAppLifetimeListener();

  return {
    name: "Deckify",
    titleView: <div className={staticClasses.Title}>Deckify</div>,
    content: <QuickAccessMenu />,
    icon: <FaMusic />,
    onDismount() {
      console.log("Deckify dismounting");
      try {
        cleanupLifetime();
        unregisterMenu();
        routerHook.removeRoute("/deckify");
        try {
          routerHook.removeGlobalComponent("DeckifyOverlay");
        } catch (err) {
          console.debug("Deckify: removeGlobalComponent skipped:", err);
        }
        unsubscribeEvents();
        if (typeof cleanupChords === "function") cleanupChords();
        resetModuleRuntimeState();
      } catch (e) {
        console.warn("Deckify dismount cleanup error:", e);
      }
    },
  };
});
