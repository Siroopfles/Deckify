import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";

const eventHandlers = new Map<string, (...args: unknown[]) => unknown>();
const addRouteMock = vi.fn();
const removeRouteMock = vi.fn();
const addGlobalComponentMock = vi.fn();
const removeGlobalComponentMock = vi.fn();
const showModalMock = vi.fn();
const navigateBackMock = vi.fn();
const closeSideMenusMock = vi.fn();
const registerSteamMenuMock = vi.fn(() => unregisterMenuMock);
const unregisterMenuMock = vi.fn();
const setMenuPositionMock = vi.fn((pos: number) => pos);
const getMenuPositionMock = vi.fn(() => 3);
const setupChordListenerMock = vi.fn(() => cleanupChordsMock);
const cleanupChordsMock = vi.fn();
const resetModuleRuntimeStateMock = vi.fn();
const backendGetStatusMock = vi.fn().mockResolvedValue({ ok: true });
const syncRuntimeStatusMock = vi.fn();
const syncNotificationSettingsMock = vi.fn();
const syncLibrespotEventMock = vi.fn();
const applyThemeBusSyncMock = vi.fn();
const handleAudioSinkEventMock = vi.fn();
const handleOfflineOutboxReadyMock = vi.fn();
const handleSteamosModeChangedMock = vi.fn();
const handleTrackMetadataNotificationMock = vi.fn();
const backendHandleAppLifetimeEventMock = vi.fn().mockResolvedValue({ ok: true });
const backendTriggerDuckingMock = vi.fn().mockResolvedValue({ ok: true });
const setActiveGameStateMock = vi.fn();
const openExpandedViewMock = vi.fn();
const notifyMessageMock = vi.fn();

const { runtimeStateMock } = vi.hoisted(() => ({
  runtimeStateMock: {
    cachedAnimationsSuspended: false,
    cachedArtworkUrl: null as string | null,
  },
}));

let mockMainRunningApp: { appid?: number | string } | undefined = undefined;

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
    eventHandlers.set(event, cb);
    return { event, cb };
  }),
  removeEventListener: vi.fn(),
  definePlugin: (fn: () => unknown) => fn,
  routerHook: {
    addRoute: (...args: unknown[]) => addRouteMock(...args),
    removeRoute: (...args: unknown[]) => removeRouteMock(...args),
    addGlobalComponent: (...args: unknown[]) => addGlobalComponentMock(...args),
    removeGlobalComponent: (...args: unknown[]) => removeGlobalComponentMock(...args),
  },
}));

vi.mock("@decky/ui", () => ({
  DialogButton: ({ children, onClick, onGamepadFocus, onGamepadBlur, style }: any) => (
    <button
      style={style}
      onClick={onClick}
      onFocus={(e) => onGamepadFocus?.(e)}
      onBlur={(e) => onGamepadBlur?.(e)}
    >
      {children}
    </button>
  ),
  Focusable: ({ children, onCancelButton, style }: any) => (
    <div style={style} data-cancel={onCancelButton ? "yes" : "no"} onKeyDown={(e) => { if (e.key === "Escape") onCancelButton?.(); }}>
      {children}
    </div>
  ),
  ModalRoot: ({ children, onCancel, closeModal }: any) => (
    <div data-testid="modal-root" onKeyDown={(e) => { if (e.key === "Escape") (onCancel ?? closeModal)?.(); }}>
      {children}
    </div>
  ),
  Navigation: {
    NavigateBack: () => navigateBackMock(),
    CloseSideMenus: () => closeSideMenusMock(),
  },
  Router: {
    get MainRunningApp() {
      return mockMainRunningApp;
    },
  },
  showModal: (...args: unknown[]) => showModalMock(...args),
  staticClasses: { Title: "title" },
}));

vi.mock("./core/steamMenu", () => ({
  getMenuPosition: () => getMenuPositionMock(),
  setMenuPosition: (pos: number) => setMenuPositionMock(pos),
  registerSteamMenu: (...args: unknown[]) => registerSteamMenuMock(...(args as [])),
}));

vi.mock("./app/qam/QuickAccessMenu", () => ({
  QuickAccessMenu: () => <div>QAM</div>,
}));

vi.mock("./app/overlay/DeckifyOverlayWrapper", () => ({
  DeckifyOverlayWrapper: () => <div>OverlayWrapper</div>,
}));

vi.mock("./i18n", () => ({
  translate: (key: string) => key,
  useTranslation: () => ({ t: (key: string, params?: Record<string, unknown>) => `${key}:${JSON.stringify(params ?? {})}` }),
}));

vi.mock("./core/pluginRuntime", () => ({
  applyThemeBusSync: () => applyThemeBusSyncMock(),
  backendGetStatus: () => backendGetStatusMock(),
  backendHandleAppLifetimeEvent: (...args: unknown[]) => backendHandleAppLifetimeEventMock(...args),
  backendTriggerDucking: (...args: unknown[]) => backendTriggerDuckingMock(...args),
  notifyMessage: (...args: unknown[]) => notifyMessageMock(...args),
  openExpandedView: () => openExpandedViewMock(),
  resetModuleRuntimeState: () => resetModuleRuntimeStateMock(),
  runtimeState: runtimeStateMock,
  setActiveGameState: (...args: unknown[]) => setActiveGameStateMock(...args),
  setupChordListener: () => setupChordListenerMock(),
  syncLibrespotEvent: (...args: unknown[]) => syncLibrespotEventMock(...args),
  syncNotificationSettings: (...args: unknown[]) => syncNotificationSettingsMock(...args),
  syncRuntimeStatus: (...args: unknown[]) => syncRuntimeStatusMock(...args),
  handleAudioSinkEvent: (...args: unknown[]) => handleAudioSinkEventMock(...args),
  handleOfflineOutboxReady: (...args: unknown[]) => handleOfflineOutboxReadyMock(...args),
  handleSteamosModeChanged: (...args: unknown[]) => handleSteamosModeChangedMock(...args),
  handleTrackMetadataNotification: (...args: unknown[]) => handleTrackMetadataNotificationMock(...args),
}));

import pluginFactory from "./index";

describe("src/index.tsx plugin entrypoint", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eventHandlers.clear();
    vi.clearAllMocks();
    mockMainRunningApp = undefined;
    runtimeStateMock.cachedAnimationsSuspended = false;
    runtimeStateMock.cachedArtworkUrl = null;
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "debug").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as any).SteamClient;
    vi.restoreAllMocks();
  });

  it("initializes, dispatches all backend events, renders route opener and menu picker modal, and cleans up on dismount", async () => {
    let lifetimeCb: ((ev: any) => Promise<void> | void) | undefined;
    const unregisterLifetime = vi.fn();
    mockMainRunningApp = { appid: "12345" };
    (window as any).SteamClient = {
      GameSessions: {
        RegisterForAppLifetimeNotifications: (cb: any) => {
          lifetimeCb = cb;
          return { unregister: unregisterLifetime };
        },
      },
    };

    const plugin = (pluginFactory as () => any)();
    expect(plugin.name).toBe("Deckify");
    expect(resetModuleRuntimeStateMock).toHaveBeenCalledTimes(1);
    expect(setActiveGameStateMock).toHaveBeenCalledWith(12345);
    expect(backendHandleAppLifetimeEventMock).toHaveBeenCalledWith(12345, true);

    // Exercise registered global component
    const globalCompFactory = addGlobalComponentMock.mock.calls[0][1] as () => any;
    const { container: overlayContainer } = render(globalCompFactory());
    expect(overlayContainer.textContent).toContain("OverlayWrapper");

    // Exercise DeckifyRouteOpener (including NavigateBack error branch)
    const RouteOpener = addRouteMock.mock.calls[0][1] as any;
    navigateBackMock.mockImplementationOnce(() => { throw new Error("no back"); });
    const { unmount: unmountRoute } = render(<RouteOpener />);
    expect(navigateBackMock).toHaveBeenCalled();
    act(() => { vi.advanceTimersByTime(100); });
    expect(openExpandedViewMock).toHaveBeenCalled();
    unmountRoute();

    // Exercise SteamMenuPositionPickerModal
    const menuEntry = (registerSteamMenuMock.mock.calls[0] as unknown as [{ onSecondary: () => void }])[0];
    menuEntry.onSecondary();
    const modalEl = showModalMock.mock.calls[0][0] as any;
    const { getByText, container: modalContainer } = render(modalEl);
    const posBtn = getByText("5");
    fireEvent.focus(posBtn);
    fireEvent.blur(posBtn);
    closeSideMenusMock.mockImplementationOnce(() => { throw new Error("no side menu"); });
    fireEvent.click(posBtn);
    expect(setMenuPositionMock).toHaveBeenCalledWith(5);
    expect(notifyMessageMock).toHaveBeenCalled();
    fireEvent.keyDown(modalContainer.firstChild as Element, { key: "Escape" });
    fireEvent.click(getByText(/common\.close/));

    // Exercise all subscribed plugin events
    eventHandlers.get("settings_changed")?.({ volume: 50 });
    expect(syncNotificationSettingsMock).toHaveBeenCalled();
    eventHandlers.get("librespot_event")?.({ event: "playing" });
    expect(syncLibrespotEventMock).toHaveBeenCalled();
    eventHandlers.get("eco_status_changed")?.({ animations_suspended: true });
    expect(runtimeStateMock.cachedAnimationsSuspended).toBe(true);
    eventHandlers.get("eco_status_changed")?.(null);
    eventHandlers.get("audio_sink_event")?.({ sink: "a" });
    expect(handleAudioSinkEventMock).toHaveBeenCalled();
    eventHandlers.get("offline_outbox_ready")?.({ pending_count: 1 });
    expect(handleOfflineOutboxReadyMock).toHaveBeenCalled();
    eventHandlers.get("steamos_mode_changed")?.({ mode: "desktop" });
    expect(handleSteamosModeChangedMock).toHaveBeenCalled();
    eventHandlers.get("track_metadata")?.({ artwork_url: "https://a/b.png" });
    expect(runtimeStateMock.cachedArtworkUrl).toBe("https://a/b.png");
    eventHandlers.get("track_metadata")?.({ image_url: "https://a/c.png" });
    expect(runtimeStateMock.cachedArtworkUrl).toBe("https://a/c.png");
    eventHandlers.get("track_metadata")?.(null);

    // Exercise app lifetime notifications (null, start, stop, restart cancels debounce, final stop triggers ducking)
    const fireLifetime = lifetimeCb as unknown as (ev: any) => Promise<void> | void;
    await fireLifetime(null);
    await fireLifetime({ nAppID: 99, bRunning: true });
    // Non-active app stop event is ignored
    await fireLifetime({ unAppID: 777, bRunning: false });
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    expect(backendTriggerDuckingMock).not.toHaveBeenCalled();
    await fireLifetime({ unAppID: 99, bRunning: false });
    await fireLifetime({ unAppID: 99, bRunning: false });
    await fireLifetime({ unAppID: 99, bRunning: true });
    await fireLifetime({ unAppID: 99, bRunning: false });
    await act(async () => {
      vi.advanceTimersByTime(3000);
      await Promise.resolve();
    });
    expect(backendTriggerDuckingMock).toHaveBeenCalledWith(false, "game");

    // Dismount (including removeGlobalComponent error branch)
    removeGlobalComponentMock.mockImplementationOnce(() => { throw new Error("skip"); });
    plugin.onDismount();
    expect(unregisterLifetime).toHaveBeenCalled();
    expect(unregisterMenuMock).toHaveBeenCalled();
    expect(removeRouteMock).toHaveBeenCalledWith("/deckify");
    expect(cleanupChordsMock).toHaveBeenCalled();
  });

  it("handles addGlobalComponent failure, numeric MainRunningApp, and onDismount outer error gracefully", () => {
    mockMainRunningApp = { appid: 42 };
    addGlobalComponentMock.mockImplementationOnce(() => { throw new Error("no global"); });
    const plugin = (pluginFactory as () => any)();
    expect(setActiveGameStateMock).toHaveBeenCalledWith(42);

    setupChordListenerMock.mockReturnValueOnce(null as any);
    unregisterMenuMock.mockImplementationOnce(() => { throw new Error("boom"); });
    plugin.onDismount();
    expect(console.warn).toHaveBeenCalled();
  });
});
