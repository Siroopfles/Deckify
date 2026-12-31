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
  DialogButton: ({ children, onClick, onGamepadFocus, onGamepadBlur, style }: Record<string, unknown>) => (
    <button
      style={style as React.CSSProperties}
      onClick={onClick as React.MouseEventHandler<HTMLButtonElement>}
      onFocus={(e) => (onGamepadFocus as ((ev: unknown) => void) | undefined)?.(e)}
      onBlur={(e) => (onGamepadBlur as ((ev: unknown) => void) | undefined)?.(e)}
    >
      {children as React.ReactNode}
    </button>
  ),
  Focusable: ({ children, onCancelButton, style }: Record<string, unknown>) => (
    <div
      style={style as React.CSSProperties}
      onKeyDown={(e) => {
        if (e.key === "Escape") (onCancelButton as (() => void) | undefined)?.();
      }}
    >
      {children as React.ReactNode}
    </div>
  ),
  ModalRoot: ({ children, onCancel, closeModal }: Record<string, unknown>) => (
    <div
      data-testid="modal-root"
      onKeyDown={(e) => {
        if (e.key === "Escape") ((onCancel ?? closeModal) as (() => void) | undefined)?.();
      }}
    >
      {children as React.ReactNode}
    </div>
  ),
  Navigation: {
    NavigateBack: () => navigateBackMock(),
    CloseSideMenus: () => closeSideMenusMock(),
  },
  Router: {
    MainRunningApp: { appid: "420" },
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
  useTranslation: () => ({ t: (key: string) => key }),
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

describe("src/index.tsx gap coverage", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    eventHandlers.clear();
    addRouteMock.mockReset();
    removeRouteMock.mockReset();
    addGlobalComponentMock.mockReset();
    removeGlobalComponentMock.mockReset();
    showModalMock.mockReset();
    navigateBackMock.mockReset();
    closeSideMenusMock.mockReset();
    registerSteamMenuMock.mockClear();
    unregisterMenuMock.mockClear();
    setMenuPositionMock.mockClear();
    setupChordListenerMock.mockClear();
    cleanupChordsMock.mockClear();
    backendHandleAppLifetimeEventMock.mockClear();
    backendTriggerDuckingMock.mockClear();
    setActiveGameStateMock.mockClear();
    notifyMessageMock.mockClear();
    openExpandedViewMock.mockClear();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("handles route opener error, position picker focus/blur/close, and app lifetime debounce", async () => {
    const plugin = (pluginFactory as unknown as () => { onDismount: () => void })();
    // String MainRunningApp appid coerced to number
    expect(setActiveGameStateMock).toHaveBeenCalledWith(420);

    // Invoke DeckifyRouteOpener with NavigateBack throwing
    navigateBackMock.mockImplementationOnce(() => {
      throw new Error("nav fail");
    });
    const RouteOpener = addRouteMock.mock.calls[0][1] as React.FC;
    const openerView = render(<RouteOpener />);
    vi.advanceTimersByTime(150);
    expect(openExpandedViewMock).toHaveBeenCalled();
    openerView.unmount();

    // Open SteamMenuPositionPickerModal via onSecondary
    const menuCfg = (registerSteamMenuMock.mock.calls[0] as unknown as [{ onSecondary: () => void }])[0];
    menuCfg.onSecondary();
    const modalEl = showModalMock.mock.calls[0][0] as React.ReactElement<{ closeModal?: () => void }>;
    const modalView = render(modalEl);

    const btn5 = modalView.getByText("5");
    fireEvent.focus(btn5);
    expect(btn5.style.outline).toContain("deckify-focus-ring");
    fireEvent.blur(btn5);
    expect(btn5.style.outline).toBe("");

    // Missing style object is handled safely by setFocusOutline
    const origStyleDesc = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "style");
    Object.defineProperty(btn5, "style", { value: undefined, configurable: true });
    try {
      fireEvent.focus(btn5);
    } finally {
      if (origStyleDesc) {
        delete (btn5 as unknown as Record<string, unknown>).style;
      }
    }

    // CloseSideMenus throwing inside handleSelect is caught
    closeSideMenusMock.mockImplementationOnce(() => {
      throw new Error("close fail");
    });
    fireEvent.click(btn5);
    expect(setMenuPositionMock).toHaveBeenCalledWith(5);
    expect(notifyMessageMock).toHaveBeenCalled();
    modalView.unmount();

    // Trigger Escape cancel and Close button
    const closeView = render(modalEl);
    fireEvent.keyDown(closeView.container.firstElementChild!, { key: "Escape" });
    fireEvent.click(closeView.getByText("common.close"));
    closeView.unmount();

    plugin.onDismount();
    expect(cleanupChordsMock).toHaveBeenCalled();
  });

  it("handles game launch canceling pending exit debounce and dismount errors", async () => {
    let lifetimeCb!: (ev: { unAppID?: number; nAppID?: number; bRunning?: boolean } | null) => Promise<void>;
    const unregLifetime = vi.fn();
    (window as unknown as Record<string, unknown>).SteamClient = {
      GameSessions: {
        RegisterForAppLifetimeNotifications: (cb: typeof lifetimeCb) => {
          lifetimeCb = cb;
          return { unregister: unregLifetime };
        },
      },
    };
    const plugin = (pluginFactory as unknown as () => { onDismount: () => void })();

    await act(async () => {
      await lifetimeCb(null);
      await lifetimeCb({ unAppID: 420, bRunning: false });
      await lifetimeCb({ nAppID: 777, bRunning: true });
      await lifetimeCb({ nAppID: 777, bRunning: false });
    });
    vi.advanceTimersByTime(3100);
    expect(backendTriggerDuckingMock).toHaveBeenCalledWith(false, "game");

    removeGlobalComponentMock.mockImplementationOnce(() => {
      throw new Error("remove fail");
    });
    plugin.onDismount();
    expect(unregLifetime).toHaveBeenCalled();

    // Non-function cleanupChords return is skipped safely on dismount
    setupChordListenerMock.mockReturnValueOnce(undefined as unknown as typeof cleanupChordsMock);
    const plugin2 = (pluginFactory as unknown as () => { onDismount: () => void })();
    plugin2.onDismount();
  });
});
