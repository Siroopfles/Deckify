import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { createElement } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const apiListeners = new Map<string, Array<(...args: unknown[]) => unknown>>();
const showModalMock = vi.fn();
const addRouteMock = vi.fn();
const removeRouteMock = vi.fn();
const addGlobalComponentMock = vi.fn();
const removeGlobalComponentMock = vi.fn();
const navigateBackMock = vi.fn();
const closeSideMenusMock = vi.fn();
const dispatchNotificationMock = vi.fn();
const findInReactTreeMock = vi.fn();
const getReactRootMock = vi.fn();
const mockCallableFn = vi.fn().mockResolvedValue({ ok: true });

const { rpcMock } = vi.hoisted(() => ({
  rpcMock: {
    startLibrespot: vi.fn().mockResolvedValue({ ok: true }),
    stopLibrespot: vi.fn().mockResolvedValue({ ok: true }),
    getStatus: vi.fn().mockResolvedValue({ ok: true }),
    startOAuth: vi.fn().mockResolvedValue({ ok: true }),
    getAuthStatus: vi.fn().mockResolvedValue({ ok: true }),
    getPendingClientId: vi.fn().mockResolvedValue({ ok: true }),
    confirmPendingClientId: vi.fn().mockResolvedValue({ ok: true }),
    rejectPendingClientId: vi.fn().mockResolvedValue({ ok: true }),
    controlPlayback: vi.fn().mockResolvedValue({ ok: true }),
    setVolume: vi.fn().mockResolvedValue({ ok: true }),
    seekPlayback: vi.fn().mockResolvedValue({ ok: true }),
    setShuffle: vi.fn().mockResolvedValue({ ok: true }),
    setRepeat: vi.fn().mockResolvedValue({ ok: true }),
    toggleLikeTrack: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
    getDevices: vi.fn().mockResolvedValue({ ok: true }),
    transferPlayback: vi.fn().mockResolvedValue({ ok: true }),
    setSetting: vi.fn().mockResolvedValue({ ok: true }),
    triggerDucking: vi.fn().mockResolvedValue({ ok: true }),
    getDuckingState: vi.fn().mockResolvedValue({ ok: true }),
    handleAppLifetimeEvent: vi.fn().mockResolvedValue({ ok: true }),
    bindCurrentMusicToGame: vi.fn().mockResolvedValue({ ok: true }),
    quickPlayPinned: vi.fn().mockResolvedValue({ ok: true }),
    getLyrics: vi.fn().mockResolvedValue({ ok: true }),
    getTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: true }),
    restoreBookmark: vi.fn().mockResolvedValue({ ok: true }),
    dismissBookmark: vi.fn().mockResolvedValue({ ok: true }),
    setPlaybackSpeed: vi.fn().mockResolvedValue({ ok: true }),
    setTravelMode: vi.fn().mockResolvedValue({ ok: true }),
    replayOfflineMutations: vi.fn().mockResolvedValue({ ok: true }),
    clearOfflineOutbox: vi.fn().mockResolvedValue({ ok: true }),
    getOfflineOutboxState: vi.fn().mockResolvedValue({ ok: true }),
    getSteamosMode: vi.fn().mockResolvedValue({ ok: true }),
    startVoiceSearch: vi.fn().mockResolvedValue({ ok: true, action: "starting" }),
    getLocale: vi.fn().mockResolvedValue({ ok: true, locale: "nl", strings: { "common.close": "Sluiten" } }),
  },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    showModal: (...args: unknown[]) => showModalMock(...args),
    findInReactTree: (...args: unknown[]) => findInReactTreeMock(...args),
    getReactRoot: (...args: unknown[]) => getReactRootMock(...args),
    Navigation: {
      NavigateBack: (...args: unknown[]) => navigateBackMock(...args),
      CloseSideMenus: (...args: unknown[]) => closeSideMenusMock(...args),
    },
    Router: { MainRunningApp: { appid: 12345 } },
    staticClasses: { Title: "title" },
  };
});

vi.mock("@decky/api", () => ({
  callable: () => mockCallableFn,
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    list.push(cb);
    apiListeners.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
    const list = apiListeners.get(event) ?? [];
    apiListeners.set(event, list.filter((x) => x !== cb));
  }),
  definePlugin: (fn: () => unknown) => fn,
  routerHook: {
    addRoute: (...args: unknown[]) => addRouteMock(...args),
    removeRoute: (...args: unknown[]) => removeRouteMock(...args),
    addGlobalComponent: (...args: unknown[]) => addGlobalComponentMock(...args),
    removeGlobalComponent: (...args: unknown[]) => removeGlobalComponentMock(...args),
  },
  toaster: { toast: vi.fn() },
}));

vi.mock("./rpcClient", () => ({ rpcClient: rpcMock }));
vi.mock("../app/modal/DeckifyExpandedModal", () => ({ DeckifyExpandedModal: () => null }));
vi.mock("../app/qam/QuickAccessMenu", () => ({ QuickAccessMenu: () => null }));
vi.mock("../app/overlay/DeckifyOverlayWrapper", () => ({ DeckifyOverlayWrapper: () => null }));
vi.mock("./notifications", () => ({
  dispatchNotification: (...args: unknown[]) => dispatchNotificationMock(...args),
  getNotificationChannel: () => "silent_banner",
  resetNotificationPrefsForTests: vi.fn(),
  syncNotificationChannelPrefs: vi.fn(),
}));
vi.mock("../shared/components/imagePipeline", () => {
  const imgMemoryCache = new Map<string, string>();
  return {
    imgMemoryCache,
    fetchWithQueueAndCache: vi.fn().mockResolvedValue("data:image/png;base64,abc"),
    isSafeDirectImageUrl: (u: string) => u.startsWith("data:image/png;base64,"),
    isSafeFetchableImageUrl: (u: string) => u.startsWith("https://i.scdn.co/"),
  };
});
vi.mock("./themeBus", () => ({ syncThemeFromState: vi.fn().mockResolvedValue(undefined) }));

import {
  handleAudioSinkEvent,
  handleSteamosModeChanged,
  resetModuleRuntimeState,
  resolveCachedArtworkSync,
  resolveProxiedArtworkAsync,
  runtimeState,
  setupChordListener,
  steamosModeListeners,
} from "./pluginRuntime";
import { getMenuPosition, registerSteamMenu, setMenuPosition } from "./steamMenu";
import { formatPlural, setUiLanguage, translate, useTranslation } from "../i18n";
import pluginDef from "../index";

function emitEvent(name: string, payload: unknown) {
  for (const cb of apiListeners.get(name) ?? []) cb(payload);
}

describe("coreR3Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    apiListeners.clear();
    resetModuleRuntimeState();
    localStorage.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as { SteamClient?: unknown }).SteamClient;
    delete (window as unknown as Record<string, unknown>).__deckifySteamMenuV1;
  });

  it("pluginRuntime: setupChordListener state changes, resume, voice states, audio sink, steamos mode, artwork", async () => {
    let stateCb: ((states: unknown) => void) | undefined;
    let resumeCb: (() => void) | undefined;
    (window as { SteamClient?: unknown }).SteamClient = {
      Input: {
        RegisterForControllerStateChanges: (cb: (states: unknown) => void) => {
          stateCb = cb;
          return { unregister: vi.fn() };
        },
      },
      System: {
        RegisterForOnResumeFromSuspend: (cb: () => void) => {
          resumeCb = cb;
          return { unregister: vi.fn() };
        },
      },
    };

    const cleanup = setupChordListener();
    expect(cleanup).toBeTypeOf("function");

    stateCb?.([{ unControllerIndex: 0, ulButtons: "not-a-bigint" }]);
    stateCb?.([{ unControllerIndex: 0, ulButtons: 0 }]);
    stateCb?.([{ unControllerIndex: 0, ulButtons: 1n << 4n }]);
    stateCb?.([{ nControllerIndex: 1, ulButtons: 0n }]);
    emitEvent("controller_input", { button: 4, pressed: false });
    emitEvent("controller_input", { button: 999, pressed: true });
    resumeCb?.();
    emitEvent("deck_resumed", {});

    const voiceCases = [
      { source: "chord", state: "listening" },
      { source: "chord", state: "transcribing" },
      { source: "chord", reason: "unavailable" },
      { source: "chord", action: "played", query: "Jazz" },
      { source: "chord", action: "played" },
      { source: "chord", action: "empty" },
      { source: "chord", action: "pause" },
      { source: "qam", state: "listening" },
    ];
    for (const vc of voiceCases) emitEvent("voice_search_state", vc);
    expect(dispatchNotificationMock).toHaveBeenCalled();

    handleAudioSinkEvent(null);
    handleAudioSinkEvent({ type: "disconnected", sink: "bt0" });
    handleAudioSinkEvent({ type: "disconnected", sink: "bt0" }); // deduped
    handleAudioSinkEvent({ type: "connected", sink_name: "HDMI" });
    handleAudioSinkEvent({ type: "custom", message: "Switched" });

    const modeListener = vi.fn();
    steamosModeListeners.add(modeListener);
    handleSteamosModeChanged({ mode: "invalid" });
    handleSteamosModeChanged({ mode: "desktop" });
    expect(runtimeState.steamosMode).toBe("desktop");
    expect(modeListener).toHaveBeenCalledWith("desktop");
    steamosModeListeners.delete(modeListener);

    expect(resolveCachedArtworkSync("")).toBeNull();
    expect(resolveCachedArtworkSync("data:image/png;base64,xyz")).toBe("data:image/png;base64,xyz");
    expect(resolveCachedArtworkSync("https://evil.example/a.png")).toBeNull();
    expect(resolveCachedArtworkSync("https://i.scdn.co/image/1")).toBeNull();
    expect(await resolveProxiedArtworkAsync("data:image/png;base64,xyz")).toBe("data:image/png;base64,xyz");
    expect(await resolveProxiedArtworkAsync("https://evil.example/a.png")).toBeNull();
    expect(await resolveProxiedArtworkAsync("https://i.scdn.co/image/2")).toBe("data:image/png;base64,abc");

    cleanup?.();
  });

  it("steamMenu: get/setMenuPosition and registerSteamMenu installs, injects, and disposes", () => {
    expect(getMenuPosition()).toBe(3);
    localStorage.setItem("DECKIFY_MENU_POSITION", "abc");
    expect(getMenuPosition()).toBe(3);
    localStorage.setItem("DECKIFY_MENU_POSITION", "99");
    expect(getMenuPosition()).toBe(3);
    expect(setMenuPosition(Number.NaN)).toBe(3);
    expect(setMenuPosition(12)).toBe(9);
    expect(getMenuPosition()).toBe(9);

    const rootEl = document.createElement("div");
    rootEl.id = "root";
    document.body.appendChild(rootEl);

    const menuItems = [
      { key: "home", type: "div", props: { route: "/home", label: "Home", onGamepadFocus: vi.fn(), icon: null } },
      { key: "deckify", type: "div", props: { route: "/deckify", label: "Old" } },
    ];
    const innerComp = () => createElement("div", null, menuItems);
    const outerComp = () => createElement("div", null, createElement("div", null, [createElement(innerComp)]));
    const parentFiber = { type: outerComp, alternate: { type: outerComp } };
    const targetFiber = { memoizedProps: { navID: "MainNavMenuContainer" }, return: parentFiber };

    getReactRootMock.mockReturnValue(targetFiber);
    findInReactTreeMock.mockImplementation((tree: unknown, pred: (n: unknown) => boolean) => {
      if (pred(targetFiber)) return targetFiber;
      if (pred(menuItems)) return menuItems;
      return tree && pred(tree) ? tree : null;
    });

    const unregister = registerSteamMenu({
      id: "deckify",
      label: "Spotify",
      route: "/deckify",
      icon: createElement("span", null, "S"),
      order: 3,
      secondaryLabel: "Move",
      onSecondary: vi.fn(),
    });

    expect(parentFiber.type).not.toBe(outerComp);
    const rendered = (parentFiber.type as () => unknown)() as { props?: { children?: { props?: { children?: Array<{ type: () => unknown }> } } } };
    const wrappedInner = rendered?.props?.children?.props?.children?.[0]?.type;
    expect(typeof wrappedInner).toBe("function");
    wrappedInner?.();

    unregister();
    expect(parentFiber.type).toBe(outerComp);
    rootEl.remove();
  });

  it("i18n: translate, formatPlural, and useTranslation loadLocale flow", () => {
    setUiLanguage("en");
    expect(translate("common.close")).toBeTruthy();
    expect(formatPlural("common.close" as never, 1, { count: 1 }, "en")).toBeTruthy();
    const { result } = renderHook(() => useTranslation());
    expect(result.current.locale).toBe("en");
    act(() => { setUiLanguage("nl"); });
    expect(result.current.uiLanguage).toBe("nl");
    setUiLanguage("en");
  });

  it("index.tsx: definePlugin mounts, fires events, opens position picker modal, and dismounts", async () => {
    vi.useFakeTimers();
    let appLifetimeCb: ((ev: { unAppID?: number; bRunning?: boolean }) => Promise<void>) | undefined;
    (window as { SteamClient?: unknown }).SteamClient = {
      GameSessions: {
        RegisterForAppLifetimeNotifications: (cb: (ev: { unAppID?: number; bRunning?: boolean }) => Promise<void>) => {
          appLifetimeCb = cb;
          return { unregister: vi.fn() };
        },
      },
    };
    const rootEl = document.createElement("div");
    rootEl.id = "root";
    document.body.appendChild(rootEl);

    const plugin = (pluginDef as unknown as () => { onDismount: () => void })();
    expect(addRouteMock).toHaveBeenCalledWith("/deckify", expect.any(Function));
    expect(addGlobalComponentMock).toHaveBeenCalledWith("DeckifyOverlay", expect.any(Function));

    emitEvent("settings_changed", { toast_enabled: true });
    emitEvent("librespot_event", { event: "playing" });
    emitEvent("eco_status_changed", { animations_suspended: true });
    emitEvent("audio_sink_event", { type: "disconnected", sink: "spk" });
    emitEvent("offline_outbox_ready", { pending_count: 1 });
    emitEvent("steamos_mode_changed", { mode: "gamepadui" });
    emitEvent("track_metadata", { name: "T", artwork_url: "https://i.scdn.co/a" });

    await appLifetimeCb?.({ unAppID: 999, bRunning: true });
    await appLifetimeCb?.({ unAppID: 999, bRunning: false });
    vi.advanceTimersByTime(3100);

    const RouteOpener = addRouteMock.mock.calls[0]?.[1] as React.FC | undefined;
    if (RouteOpener) {
      render(createElement(RouteOpener));
      vi.advanceTimersByTime(150);
    }

    const menuState = (window as unknown as Record<string, { entries?: Map<string, { onSecondary?: () => void }> }>).__deckifySteamMenuV1;
    const entry = menuState?.entries?.get("deckify");
    showModalMock.mockClear();
    entry?.onSecondary?.();
    expect(showModalMock).toHaveBeenCalled();
    const pickerEl = showModalMock.mock.calls[0]?.[0];
    if (pickerEl) {
      render(pickerEl);
      fireEvent.click(screen.getByText("5"));
      expect(getMenuPosition()).toBe(5);
    }

    plugin.onDismount();
    expect(removeRouteMock).toHaveBeenCalledWith("/deckify");
    expect(removeGlobalComponentMock).toHaveBeenCalledWith("DeckifyOverlay");
    rootEl.remove();
  });
});
