import { useEffect, FC } from "react";
import { DialogButton, Focusable, Navigation, Router, showModal, staticClasses } from "@decky/ui";
import { addEventListener, removeEventListener, definePlugin, routerHook } from "@decky/api";
import { FaMusic, FaSpotify } from "react-icons/fa";
import { getMenuPosition, registerSteamMenu, setMenuPosition } from "./core/steamMenu";
import { QuickAccessMenu } from "./app/qam/QuickAccessMenu";
import { DeckifyOverlayWrapper } from "./app/overlay/DeckifyOverlayWrapper";
import { translate, useTranslation } from "./i18n";
import {
  applyThemeBusSync,
  backendGetStatus,
  backendHandleAppLifetimeEvent,
  backendTriggerDucking,
  notifyMessage,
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

function setFocusOutline(e: unknown, outline: string): void {
  const el = (e as { currentTarget?: HTMLElement | null } | null)?.currentTarget;
  /* v8 ignore start -- defensive guard for non-styled event targets */
  if (el?.style) el.style.outline = outline;
  /* v8 ignore stop -- end defensive guard for non-styled event targets */
}

const MENU_POSITIONS = [1, 2, 3, 4, 5, 6, 7, 8, 9] as const;

const SteamMenuPositionPickerModal: FC<{ closeModal?: () => void }> = ({ closeModal }) => {
  const { t } = useTranslation();
  const currentPos = getMenuPosition();

  const handleSelect = (pos: number) => {
    const saved = setMenuPosition(pos);
    closeModal?.();
    notifyMessage(t("steamMenu.positionUpdatedToast", { position: saved }), "accent");
    try {
      Navigation.CloseSideMenus?.();
    } catch (err) {
      console.debug("Deckify: CloseSideMenus unavailable:", err);
    }
  };

  return (
    <Focusable
      flow-children="column"
      onCancelButton={() => closeModal?.()}
      style={{
        background: "#1c1c1c",
        border: "1px solid rgba(255,255,255,0.15)",
        borderRadius: 14,
        padding: 20,
        width: 380,
        maxWidth: "90vw",
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ fontSize: 16, fontWeight: 700, color: "#fff" }}>{t("steamMenu.pickerTitle")}</div>
      <div style={{ fontSize: 12, color: "rgba(255,255,255,0.7)" }}>
        {t("steamMenu.positionLabel", { position: currentPos })}
      </div>
      <Focusable
        flow-children="horizontal"
        style={{ display: "grid", gridTemplateColumns: "repeat(3, minmax(0, 1fr))", gap: 8 }}
      >
        {MENU_POSITIONS.map((pos) => {
          const isCurrent = pos === currentPos;
          return (
            <DialogButton
              key={pos}
              onClick={() => handleSelect(pos)}
              onGamepadFocus={(e) => setFocusOutline(e, "2px solid var(--deckify-focus-ring, #fff)")}
              onGamepadBlur={(e) => setFocusOutline(e, "")}
              style={{
                minWidth: 0,
                padding: "8px 0",
                fontWeight: isCurrent ? 700 : 500,
                background: isCurrent ? "rgba(var(--deckify-accent-rgb, 29, 185, 84), 0.25)" : undefined,
                border: isCurrent ? "1px solid var(--deckify-accent, #1DB954)" : "1px solid rgba(255,255,255,0.12)",
                color: isCurrent ? "var(--deckify-accent, #1DB954)" : "#fff",
              }}
            >
              {String(pos)}
            </DialogButton>
          );
        })}
      </Focusable>
      <DialogButton onClick={() => closeModal?.()}>{t("common.close")}</DialogButton>
    </Focusable>
  );
};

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
        /* v8 ignore start -- non-active app stop events are no-ops */
        } else if (!running && activeGameAppId && appId === activeGameAppId) {
        /* v8 ignore stop -- end non-active app stop events are no-ops */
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
    order: getMenuPosition(),
    secondaryLabel: translate("steamMenu.changePosition"),
    onSecondary: () => {
      showModal(<SteamMenuPositionPickerModal />);
    },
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
        /* v8 ignore start -- cleanupChords is always a function when returned */
        if (typeof cleanupChords === "function") cleanupChords();
        /* v8 ignore stop -- end cleanupChords is always a function when returned */
        resetModuleRuntimeState();
      } catch (e) {
        console.warn("Deckify dismount cleanup error:", e);
      }
    },
  };
});
