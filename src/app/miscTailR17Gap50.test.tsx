import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render } from "@testing-library/react";
import * as v from "valibot";
import type { PlaylistItem, StatusResponse, SyncedLine, TrackItem } from "../contracts/types";

const mockApi = vi.hoisted(() => ({
  toast: vi.fn(),
  callableImpl: vi.fn<(method: string) => (...args: unknown[]) => unknown>(),
  eventHandlers: new Map<string, (...args: unknown[]) => unknown>(),
  addRoute: vi.fn(),
  removeRoute: vi.fn(),
  addGlobalComponent: vi.fn(),
  removeGlobalComponent: vi.fn(),
  showModal: vi.fn(),
  navigateBack: vi.fn(),
  closeSideMenus: vi.fn(),
  mainRunningApp: { appid: undefined as number | string | undefined },
  pluginDef: null as null | { name: string; content: React.ReactElement; onDismount: () => void },
  openExpandedView: vi.fn(),
  backendGetStatus: vi.fn().mockResolvedValue(null),
  backendHandleAppLifetimeEvent: vi.fn().mockResolvedValue(undefined),
  backendTriggerDucking: vi.fn().mockResolvedValue(undefined),
  notifyMessage: vi.fn(),
  setupChordListener: vi.fn(() => vi.fn()),
  syncLibrespotEvent: vi.fn(),
  syncNotificationSettings: vi.fn(),
  syncRuntimeStatus: vi.fn(),
  applyThemeBusSync: vi.fn(),
  setActiveGameState: vi.fn(),
  resetModuleRuntimeState: vi.fn(),
  handleAudioSinkEvent: vi.fn(),
  handleOfflineOutboxReady: vi.fn(),
  handleSteamosModeChanged: vi.fn(),
  handleTrackMetadataNotification: vi.fn(),
  registerSteamMenu: vi.fn<(cfg: unknown) => () => void>(() => vi.fn()),
  steamMenuOnSecondary: null as null | (() => void),
}));

const mockRpc = vi.hoisted(() => ({
  smartShufflePlaylist: vi.fn(),
  getDeckyHealth: vi.fn(),
  setSetting: vi.fn().mockResolvedValue({ ok: true }),
  getVoiceSearchStatus: vi.fn(),
  listVoiceSources: vi.fn(),
  downloadVoiceModel: vi.fn(),
  deleteVoiceModel: vi.fn(),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  return {
    ...base,
    showModal: (...args: unknown[]) => mockApi.showModal(...args),
    Navigation: {
      NavigateBack: () => mockApi.navigateBack(),
      CloseSideMenus: () => mockApi.closeSideMenus(),
    },
    Router: {
      get MainRunningApp() {
        return mockApi.mainRunningApp;
      },
    },
  };
});

vi.mock("@decky/api", () => ({
  toaster: { toast: (...args: unknown[]) => mockApi.toast(...args) },
  callable: (method: string) => mockApi.callableImpl(method),
  addEventListener: (event: string, cb: (...args: unknown[]) => unknown) => {
    mockApi.eventHandlers.set(event, cb);
    return cb;
  },
  removeEventListener: (event: string) => {
    mockApi.eventHandlers.delete(event);
  },
  definePlugin: (factory: () => { name: string; content: React.ReactElement; onDismount: () => void }) => {
    mockApi.pluginDef = factory();
    return mockApi.pluginDef;
  },
  routerHook: {
    addRoute: (...args: unknown[]) => mockApi.addRoute(...args),
    removeRoute: (...args: unknown[]) => mockApi.removeRoute(...args),
    addGlobalComponent: (...args: unknown[]) => mockApi.addGlobalComponent(...args),
    removeGlobalComponent: (...args: unknown[]) => mockApi.removeGlobalComponent(...args),
  },
}));

vi.mock("../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) => (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

vi.mock("../core/steamMenu", () => ({
  getMenuPosition: () => 3,
  setMenuPosition: (pos: number) => pos,
  registerSteamMenu: (cfg: { onSecondary?: () => void }) => {
    mockApi.steamMenuOnSecondary = cfg.onSecondary ?? null;
    return mockApi.registerSteamMenu(cfg);
  },
}));

vi.mock("../core/pluginRuntime", () => ({
  runtimeState: { cachedAnimationsSuspended: false, cachedArtworkUrl: null as string | null },
  applyThemeBusSync: (...a: unknown[]) => mockApi.applyThemeBusSync(...a),
  backendGetStatus: (...a: unknown[]) => mockApi.backendGetStatus(...a),
  backendHandleAppLifetimeEvent: (...a: unknown[]) => mockApi.backendHandleAppLifetimeEvent(...a),
  backendTriggerDucking: (...a: unknown[]) => mockApi.backendTriggerDucking(...a),
  notifyMessage: (...a: unknown[]) => mockApi.notifyMessage(...a),
  openExpandedView: (...a: unknown[]) => mockApi.openExpandedView(...a),
  resetModuleRuntimeState: (...a: unknown[]) => mockApi.resetModuleRuntimeState(...a),
  setActiveGameState: (...a: unknown[]) => mockApi.setActiveGameState(...a),
  setupChordListener: () => mockApi.setupChordListener(),
  syncLibrespotEvent: (...a: unknown[]) => mockApi.syncLibrespotEvent(...a),
  syncNotificationSettings: (...a: unknown[]) => mockApi.syncNotificationSettings(...a),
  syncRuntimeStatus: (...a: unknown[]) => mockApi.syncRuntimeStatus(...a),
  handleAudioSinkEvent: (...a: unknown[]) => mockApi.handleAudioSinkEvent(...a),
  handleOfflineOutboxReady: (...a: unknown[]) => mockApi.handleOfflineOutboxReady(...a),
  handleSteamosModeChanged: (...a: unknown[]) => mockApi.handleSteamosModeChanged(...a),
  handleTrackMetadataNotification: (...a: unknown[]) => mockApi.handleTrackMetadataNotification(...a),
}));

vi.mock("./qam/QuickAccessMenu", () => ({ QuickAccessMenu: () => <div data-testid="mock-qam" /> }));
vi.mock("./overlay/DeckifyOverlayWrapper", () => ({
  DeckifyOverlayWrapper: () => <div data-testid="mock-overlay" />,
}));

import { deletePlaylistWithAbort, runPlaylistSmartShuffle } from "../features/library/playlistSmartShuffle";
import { SilentBanner, resolveSafeCoverUrl, BANNER_DURATION_MS, BANNER_FADE_START_MS } from "./overlay/SilentBanner";
import { AudioFeaturesFilterModal } from "../features/library/AudioFeaturesFilterModal";
import { scheduleOverlayLyricTicks } from "./overlay/overlayLyricTimer";
import {
  dispatchNotification,
  getNotificationChannel,
  resetNotificationPrefsForTests,
  setNotificationChannel,
  syncNotificationChannelPrefs,
} from "../core/notifications";
import { DeckyHealthRow } from "../features/settings/DeckyHealthRow";
import { buildFullChordBindings, clampFromMeta, getSettingMeta } from "../features/settings/settingsCardHelpers";
import { renderAudioDuckingSettingsCard, renderLatencyCalibrationCard } from "../features/settings/settingsDuckingCards";
import { parseUlButtons, subscribePocketGamepadInputs, unregisterGamepadHandle, type PocketGamepadWindow } from "./overlay/pocketModeInput";
import { emitBanner, MAX_RECENT_NOTIFICATION_KEYS, notifyToast, resetBannerBusForTests, subscribeBanner } from "../core/bannerBus";
import { DECKIFY_STYLE_ELEMENT_ID, ensureDeckifyStyles, getSemanticThemeVars } from "../core/styles";
import { DEFAULT_RPC_TIMEOUT_MS, invokeValidated, isValidationFailureEnvelope, redactIssues, RpcTimeoutError, RpcValidationError } from "../core/rpc/base";
import { RecentTab } from "../features/library/RecentTab";
import { ControlsChordsCategory } from "../features/settings/ControlsChordsCategory";
import { SettingsTab } from "../features/settings/SettingsTab";
import { GAMEPAD_BUTTON } from "../core/chords";
import type { useSettingsTabController } from "../features/settings/settingsCards";
import pluginExport from "../index";

const tStub = ((key: string, params?: Record<string, unknown>) =>
  params ? `${key}:${JSON.stringify(params)}` : key) as unknown as Parameters<typeof runPlaylistSmartShuffle>[0]["t"];

let fakeNow = 10_000;
function advanceClickClock() {
  fakeNow += 200;
}

describe("miscTailR17Gap50 coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fakeNow = 10_000;
    vi.spyOn(Date, "now").mockImplementation(() => fakeNow);
    resetBannerBusForTests();
    resetNotificationPrefsForTests();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
    Object.defineProperty(document, "hidden", { configurable: true, value: false });
  });

  it("covers playlistSmartShuffle abort, fallback, empty error, and false ok branches", async () => {
    const pl = { id: "p1", name: "Mix" } as unknown as PlaylistItem;
    const onCleared = vi.fn();
    await deletePlaylistWithAbort({ confirmDeletePlaylist: null, onCleared });
    expect(onCleared).not.toHaveBeenCalled();
    await deletePlaylistWithAbort({ confirmDeletePlaylist: pl, onCleared });
    expect(onCleared).toHaveBeenCalledTimes(1);
    const ac = new AbortController();
    ac.abort();
    await deletePlaylistWithAbort({ confirmDeletePlaylist: pl, onDeletePlaylist: () => Promise.resolve(), signal: ac.signal, onCleared });
    expect(onCleared).toHaveBeenCalledTimes(1);
    await deletePlaylistWithAbort({ confirmDeletePlaylist: pl, onDeletePlaylist: () => Promise.reject(new Error("")), onCleared });
    await deletePlaylistWithAbort({ confirmDeletePlaylist: pl, onDeletePlaylist: () => Promise.reject("boom"), onCleared });
    expect(mockApi.toast).toHaveBeenCalledTimes(2);
    const abortErr = Object.assign(new Error("aborted"), { name: "AbortError" });
    await deletePlaylistWithAbort({ confirmDeletePlaylist: pl, onDeletePlaylist: () => Promise.reject(abortErr), onCleared });
    expect(mockApi.toast).toHaveBeenCalledTimes(2);
    const setBusy = vi.fn();
    const setActive = vi.fn();
    await runPlaylistSmartShuffle({ activePlaylist: null, playlistTracks: [], smartShuffling: false, setSmartShuffling: setBusy, setSmartShuffleActive: setActive, t: tStub });
    await runPlaylistSmartShuffle({ activePlaylist: pl, playlistTracks: [], smartShuffling: true, setSmartShuffling: setBusy, setSmartShuffleActive: setActive, t: tStub });
    expect(setBusy).not.toHaveBeenCalled();
    mockRpc.smartShufflePlaylist.mockResolvedValueOnce({ ok: true, used_fallback: true });
    await runPlaylistSmartShuffle({ activePlaylist: pl, playlistTracks: [{ uri: "spotify:track:1" }, { uri: "" }] as unknown as TrackItem[], smartShuffling: false, setSmartShuffling: setBusy, setSmartShuffleActive: setActive, t: tStub });
    expect(mockApi.toast).toHaveBeenCalledWith(expect.objectContaining({ body: "smartShuffle.fallbackToast" }));
    mockRpc.smartShufflePlaylist.mockResolvedValueOnce({ ok: false });
    await runPlaylistSmartShuffle({ activePlaylist: pl, playlistTracks: [], smartShuffling: false, setSmartShuffling: setBusy, setSmartShuffleActive: setActive, t: tStub });
    const ac2 = new AbortController();
    mockRpc.smartShufflePlaylist.mockImplementationOnce(async () => { ac2.abort(); return { ok: true }; });
    setBusy.mockClear();
    await runPlaylistSmartShuffle({ activePlaylist: pl, playlistTracks: [], smartShuffling: false, signal: ac2.signal, setSmartShuffling: setBusy, setSmartShuffleActive: setActive, t: tStub });
    expect(setBusy).toHaveBeenCalledTimes(1);
    mockRpc.smartShufflePlaylist.mockRejectedValueOnce(new Error("fail"));
    await runPlaylistSmartShuffle({ activePlaylist: pl, playlistTracks: [], smartShuffling: false, setSmartShuffling: setBusy, setSmartShuffleActive: setActive, t: tStub });
    const ac3 = new AbortController();
    mockRpc.smartShufflePlaylist.mockImplementationOnce(async () => { ac3.abort(); throw new Error("aborted"); });
    await runPlaylistSmartShuffle({ activePlaylist: pl, playlistTracks: [], smartShuffling: false, signal: ac3.signal, setSmartShuffling: setBusy, setSmartShuffleActive: setActive, t: tStub });
  });

  it("covers src/index.tsx global component and route opener", () => {
    vi.useFakeTimers();
    expect(pluginExport).toBeTruthy();
    expect(mockApi.pluginDef?.name).toBe("Deckify");

    const overlayFactory = mockApi.addGlobalComponent.mock.calls[0]?.[1] as (() => React.ReactElement) | undefined;
    if (overlayFactory) expect(render(overlayFactory()).getByTestId("mock-overlay")).toBeTruthy();

    const RouteOpener = mockApi.addRoute.mock.calls[0]?.[1] as React.FC | undefined;
    if (RouteOpener) {
      mockApi.navigateBack.mockImplementationOnce(() => { throw new Error("no back"); });
      render(<RouteOpener />);
      vi.advanceTimersByTime(100);
      expect(mockApi.openExpandedView).toHaveBeenCalled();
    }
  });

  it("covers src/index.tsx plugin event subscriptions", () => {
    const emit = (name: string, payload: unknown) => {
      mockApi.eventHandlers.get(name)?.(payload);
    };
    emit("settings_changed", { silent_banner_enabled: true });
    emit("librespot_event", { type: "playing" });
    emit("eco_status_changed", { animations_suspended: true });
    emit("eco_status_changed", null);
    emit("audio_sink_event", { sink: "deck" });
    emit("offline_outbox_ready", { count: 1 });
    emit("steamos_mode_changed", { mode: "gamemode" });
    emit("track_metadata", { artwork_url: "http://127.0.0.1/a.png" });
    emit("track_metadata", { image_url: "http://127.0.0.1/b.png" });
    emit("track_metadata", {});
    emit("track_metadata", null);
    expect(mockApi.applyThemeBusSync).toHaveBeenCalled();
  });

  it("covers src/index.tsx position picker modal and dismount", () => {
    mockApi.steamMenuOnSecondary?.();
    const modalEl = mockApi.showModal.mock.calls[0]?.[0] as React.ReactElement | undefined;
    if (modalEl) {
      mockApi.closeSideMenus.mockImplementationOnce(() => { throw new Error("no close"); });
      const closeModal = vi.fn();
      const { getByRole } = render(React.cloneElement(modalEl, { closeModal } as Record<string, unknown>));
      const posBtn = getByRole("button", { name: "3" });
      fireEvent.focus(posBtn);
      expect((posBtn as HTMLElement).style.outline).toContain("solid");
      fireEvent.blur(posBtn);
      expect((posBtn as HTMLElement).style.outline).toBe("");
      fireEvent.click(posBtn);
      expect(closeModal).toHaveBeenCalled();
      expect(mockApi.notifyMessage).toHaveBeenCalled();
    }

    mockApi.pluginDef?.onDismount();
    expect(mockApi.removeRoute).toHaveBeenCalledWith("/deckify");
  });

  it("covers SilentBanner corners, tones, safe cover, replacement, fade, and disable", () => {
    vi.useFakeTimers();
    expect(resolveSafeCoverUrl("data:image/svg+xml,<svg/>")).toBeNull();
    const onVis = vi.fn();
    const { rerender, queryByTestId, getByTestId } = render(
      <SilentBanner enabled position="weird" hudVisible hudPosition="top_right" onVisibilityChange={onVis} />,
    );
    expect(queryByTestId("deckify-silent-banner")).toBeNull();
    act(() => { emitBanner({ text: "First", secondaryText: "Sub", tone: "error", imageUrl: "data:image/png;base64,iVBORw0KGgo=", key: "b1" }); });
    expect(getByTestId("deckify-silent-banner")).toBeTruthy();
    rerender(<SilentBanner enabled position="bottom_left" hudVisible hudPosition="top-right" onVisibilityChange={onVis} />);
    act(() => { emitBanner({ text: "Second", tone: "neutral", key: "b2" }); });
    act(() => { vi.advanceTimersByTime(BANNER_FADE_START_MS); });
    expect(getByTestId("deckify-silent-banner").style.opacity).toBe("0");
    act(() => { vi.advanceTimersByTime(BANNER_DURATION_MS); });
    expect(queryByTestId("deckify-silent-banner")).toBeNull();
    act(() => { emitBanner({ text: "Third", tone: "accent", key: "b3" }); });
    rerender(<SilentBanner enabled={false} onVisibilityChange={onVis} />);
    expect(queryByTestId("deckify-silent-banner")).toBeNull();
  });

  it("covers AudioFeaturesFilterModal focus restore, cancel event, steppers, reset, apply", () => {
    const returnTarget = document.createElement("button");
    const focusSpy = vi.spyOn(returnTarget, "focus");
    const onApply = vi.fn();
    const onClose = vi.fn();
    const { getByTestId, getByLabelText, unmount } = render(
      <AudioFeaturesFilterModal
        value={{ bpmMin: 80, bpmMax: 140, energyMin: 20, energyMax: 80 }}
        cachedCount={5}
        totalCount={10}
        onApply={onApply}
        onClose={onClose}
        returnFocusTarget={returnTarget}
      />,
    );
    const modal = getByTestId("audio-features-filter-modal");
    modal.dispatchEvent(new Event("vgp_oncancel", { bubbles: true, cancelable: true }));
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.change(getByLabelText("Min Energy"), { target: { value: "NaN" } });
    fireEvent.change(getByLabelText("Max Energy"), { target: { value: "70" } });
    advanceClickClock();
    fireEvent.click(getByTestId("audio-filter-bpm-min-inc"));
    advanceClickClock();
    fireEvent.click(getByTestId("audio-filter-bpm-min-dec"));
    advanceClickClock();
    fireEvent.click(getByTestId("audio-filter-bpm-max-inc"));
    advanceClickClock();
    fireEvent.click(getByTestId("audio-filter-bpm-max-dec"));
    advanceClickClock();
    fireEvent.click(getByTestId("audio-filter-reset-btn"));
    advanceClickClock();
    fireEvent.click(getByTestId("audio-filter-apply-btn"));
    expect(onApply).toHaveBeenCalled();

    unmount();
    expect(focusSpy).toHaveBeenCalled();
  });

  it("covers overlayLyricTimer empty lyrics, hidden init, and pre-existing timer", () => {
    vi.useFakeTimers();
    const existing = setTimeout(() => {}, 1000);
    const ref: { current: ReturnType<typeof setTimeout> | null } = { current: existing };
    const setIdx = vi.fn();
    const cleanup = scheduleOverlayLyricTicks({
      lyricTimerRef: ref,
      posAnchorRef: { current: { posMs: 0, atMs: 0 } },
      syncedLyrics: [] as SyncedLine[],
      lyricsOffsetMs: 0, trackLyricsOffsetMs: 0, sinkLatencyOffsetMs: 0,
      computeEffectivePosMs: () => 0,
      findActiveIndex: () => -1,
      setActiveLineIndex: setIdx,
    });
    expect(ref.current).toBeNull();
    cleanup();

    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    const cleanupHidden = scheduleOverlayLyricTicks({
      lyricTimerRef: ref,
      posAnchorRef: { current: { posMs: 0, atMs: 0 } },
      syncedLyrics: [{ time_ms: 0, text: "A" }],
      lyricsOffsetMs: 0, trackLyricsOffsetMs: 0, sinkLatencyOffsetMs: 0,
      computeEffectivePosMs: () => 0,
      findActiveIndex: () => 0,
      setActiveLineIndex: setIdx,
    });
    expect(ref.current).toBeNull();
    cleanupHidden();
  });

  it("covers notifications invalid channel, off, chime catch, toast fields, and toast catch", () => {
    setNotificationChannel("track_change", "bogus" as unknown as "toast");
    expect(getNotificationChannel("track_change")).toBe("silent_banner");
    syncNotificationChannelPrefs({ track_change: "invalid", audio_sink: "off" }, false);
    expect(getNotificationChannel("track_change")).toBe("toast");
    expect(getNotificationChannel("audio_sink")).toBe("off");
    expect(dispatchNotification({ type: "audio_sink", text: "muted" })).toEqual({ channel: "off", delivered: false });
    setNotificationChannel("chord_action", "silent_banner");
    expect(dispatchNotification({ type: "chord_action", text: "Next", onBannerChime: () => { throw new Error("chime"); } })).toEqual({ channel: "silent_banner", delivered: true });
    expect(dispatchNotification({ type: "playback_error", text: "Err", secondaryText: "Detail", tone: "error", playSound: true, sound: 2, onClick: vi.fn(), logo: "L" })).toEqual({ channel: "toast", delivered: true });
    expect(mockApi.toast).toHaveBeenCalledWith(expect.objectContaining({ body: "Err — Detail", playSound: true, sound: 2, logo: "L" }));
    mockApi.toast.mockImplementationOnce(() => { throw new Error("boom"); });
    expect(dispatchNotification({ type: "playback_error", text: "Err2", tone: "error" })).toEqual({ channel: "toast", delivered: false });
  });

  it("covers DeckyHealthRow ok:false, null, reject, and missing fields", async () => {
    mockRpc.getDeckyHealth.mockResolvedValueOnce({ ok: false });
    const r1 = render(<DeckyHealthRow />);
    expect(await r1.findByTestId("decky-health-unavailable")).toBeTruthy();
    r1.unmount();

    mockRpc.getDeckyHealth.mockResolvedValueOnce(null);
    const r2 = render(<DeckyHealthRow />);
    expect(await r2.findByTestId("decky-health-unavailable")).toBeTruthy();
    r2.unmount();

    mockRpc.getDeckyHealth.mockRejectedValueOnce(new Error("down"));
    const r3 = render(<DeckyHealthRow />);
    expect(await r3.findByTestId("decky-health-unavailable")).toBeTruthy();
    r3.unmount();

    mockRpc.getDeckyHealth.mockResolvedValueOnce({ ok: true, plugin_runtime_ok: false, cef_cdp_reachable: false });
    const r4 = render(<DeckyHealthRow />);
    expect((await r4.findByTestId("decky-health-version")).textContent).toContain("?");
    expect(r4.getByTestId("decky-health-cef").textContent).toContain("9229");
    r4.unmount();
  });

  it("covers settingsCardHelpers clampFromMeta and buildFullChordBindings fallbacks", () => {
    expect(getSettingMeta("nonexistent.key")).toBeUndefined();
    expect(clampFromMeta("nonexistent.key", 12.6, false)).toBe(12.6);
    expect(clampFromMeta("nonexistent.key", 12.6, true)).toBe(12.6);
    const full = buildFullChordBindings(
      { play_pause: "not-an-array" as unknown as number[] },
      { next: [1, 2] },
    );
    expect(Array.isArray(full.play_pause)).toBe(true);
    expect(full.next).toEqual([1, 2]);
  });

  it("covers settingsDuckingCards fallback translator, negative ms, fixed mode, and toggles", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const onLaunch = vi.fn();
    const c1 = render(
      <>
        {renderLatencyCalibrationCard({ effectiveOffsetMs: -42, onLaunch })}
        {renderLatencyCalibrationCard({ effectiveOffsetMs: 15, onLaunch, t: tStub })}
        {renderAudioDuckingSettingsCard({
          status: { settings: { auto_ducking: false, ducking_mode: "fixed", voice_ducking_enabled: false } } as unknown as StatusResponse,
          localSettings: {},
          updateSetting,
          showToast,
          refreshStatus,
        })}
      </>,
    );
    expect(c1.getAllByTestId("latency-calibration-card")[0].textContent).toContain("-42 ms");
    expect(c1.getAllByTestId("latency-calibration-card")[1].textContent).toContain("+15 ms");
    c1.unmount();

    const c2 = render(
      <>{renderAudioDuckingSettingsCard({
        status: { settings: { auto_ducking: true, ducking_mode: "fixed", voice_ducking_enabled: true } } as unknown as StatusResponse,
        localSettings: {},
        updateSetting,
        showToast,
        refreshStatus,
      })}</>,
    );
    advanceClickClock();
    fireEvent.click(c2.getByText("Proportional (-50%)"));
    advanceClickClock();
    fireEvent.click(c2.getByText("Game Audio Ducking"));
    advanceClickClock();
    fireEvent.click(c2.getByText("Voice Chat Ducking (Discord / Steam Voice)"));
    c2.unmount();
  });

  it("covers pocketModeInput parse, unregister, input messages, state changes, and focusNav", () => {
    unregisterGamepadHandle(null);
    const fnHandle = vi.fn();
    unregisterGamepadHandle(fnHandle);
    expect(fnHandle).toHaveBeenCalled();
    unregisterGamepadHandle({ unregister: () => { throw new Error("stale"); } });

    expect(parseUlButtons(5n)).toBe(5n);
    expect(parseUlButtons(4.9)).toBe(4n);
    expect(parseUlButtons(Number.NaN)).toBeNull();
    expect(parseUlButtons(" 12 ")).toBe(12n);
    expect(parseUlButtons("")).toBeNull();
    expect(parseUlButtons("not-a-number")).toBeNull();

    const onBtn = vi.fn();
    let msgCb: ((m: unknown) => void) | undefined;
    const winMsg: PocketGamepadWindow = {
      SteamClient: {
        Input: {
          RegisterForControllerInputMessages: (cb) => { msgCb = cb; return { unregister: vi.fn() }; },
        },
      },
    };
    expect(subscribePocketGamepadInputs(winMsg, onBtn)).toHaveLength(1);
    msgCb?.({ nA: 999999, bA: true });
    msgCb?.([null, { nA: "bad", bA: true }]);

    let stateCb: ((s: unknown) => void) | undefined;
    const winState: PocketGamepadWindow = {
      SteamClient: {
        Input: {
          RegisterForControllerInputMessages: () => { throw new Error("fail"); },
          RegisterForControllerStateChanges: (cb) => { stateCb = cb; return () => {}; },
        },
      },
    };
    expect(subscribePocketGamepadInputs(winState, onBtn)).toHaveLength(1);
    stateCb?.(null);
    stateCb?.([{ nControllerIndex: 1, ulButtons: "bad" }, { nControllerIndex: 1, ulButtons: 0 }]);
    const lbMask = 1n << BigInt(GAMEPAD_BUTTON.BUMPER_LEFT);
    stateCb?.([{ unControllerIndex: 2, ulButtons: lbMask.toString() }]);
    expect(onBtn).toHaveBeenCalledWith(GAMEPAD_BUTTON.BUMPER_LEFT, true);

    const winNav: PocketGamepadWindow = {
      FocusNavController: {
        m_rgGamepadInputSources: [{
          RegisterForGamepadButtonDown: (cb) => { cb(5); return "down"; },
        }],
      },
    };
    expect(subscribePocketGamepadInputs(winNav, onBtn)).toEqual(["down"]);

    const winNavThrow: PocketGamepadWindow = {
      FocusNavController: {
        m_rgGamepadInputSources: [{
          RegisterForGamepadButtonDown: () => { throw new Error("nope"); },
        }],
      },
    };
    expect(subscribePocketGamepadInputs(winNavThrow, onBtn)).toEqual([]);
  });

  it("covers bannerBus string input, priority suppression, replace, eviction, and notifyToast", () => {
    const received: string[] = [];
    const unsub = subscribeBanner((b) => received.push(b.text));
    expect(emitBanner("hi")?.text).toBe("hi");
    expect(emitBanner({ text: "crit", tone: "error", key: "crit" })?.priority).toBe("critical");
    expect(emitBanner({ text: "low", priority: "low", key: "low" })).toBeNull();
    expect(emitBanner({ text: "crit2", tone: "error", key: "crit", replace: true })?.text).toBe("crit2");

    for (let i = 0; i < MAX_RECENT_NOTIFICATION_KEYS + 5; i += 1) {
      emitBanner({ text: `m${i}`, key: `k${i}` });
    }
    const toastFn = vi.fn();
    expect(notifyToast("t1", toastFn, "low")).toBe(true);
    expect(notifyToast("t1", toastFn, "low")).toBe(false);
    expect(notifyToast("t1", toastFn, "normal")).toBe(true);
    unsub();
    expect(received.length).toBeGreaterThan(2);
  });

  it("covers core/styles ensureDeckifyStyles no-head, idempotency, and getSemanticThemeVars", () => {
    ensureDeckifyStyles(null);
    ensureDeckifyStyles({ head: null } as unknown as Document);
    ensureDeckifyStyles(document);
    ensureDeckifyStyles(document);
    expect(document.head.querySelectorAll(`#${DECKIFY_STYLE_ELEMENT_ID}`).length).toBe(1);
    expect((getSemanticThemeVars() as Record<string, unknown>)["--deckify-z-banner"]).toBe(10000);
  });

  it("covers core/rpc/base error formatting, envelope guard, redactIssues, validation fail, and timeout", async () => {
    const err = new RpcValidationError("m", [
      { kind: "schema", type: "string", input: "secret", expected: "string", received: "1", message: "Invalid type" } as v.BaseIssue<unknown>,
    ]);
    expect(err.message).toContain("<root>");
    expect(isValidationFailureEnvelope(null)).toBe(false);
    expect(isValidationFailureEnvelope([])).toBe(false);
    expect(isValidationFailureEnvelope({ ok: true })).toBe(false);
    expect(isValidationFailureEnvelope({ ok: false, error: { code: "other" } })).toBe(false);
    expect(isValidationFailureEnvelope({ ok: false, error: { code: "validation_error", message: "x", retryable: false } })).toBe(true);

    expect(redactIssues([{ kind: "schema", type: "string", input: "s", expected: "string", received: "1", message: "Bad but received secret" } as v.BaseIssue<unknown>])[0].message).toBe("Bad");

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    mockApi.callableImpl.mockReturnValueOnce(async () => ({ bad: true }));
    const res = await invokeValidated("test_m", v.object({ ok: v.literal(true) }));
    expect(isValidationFailureEnvelope(res)).toBe(true);
    expect(warnSpy).toHaveBeenCalled();

    mockApi.callableImpl.mockReturnValueOnce(async () => { throw new Error("net"); });
    await expect(invokeValidated("test_m", v.object({ ok: v.literal(true) }))).rejects.toThrow("net");

    vi.useFakeTimers();
    mockApi.callableImpl.mockReturnValueOnce(() => new Promise(() => {}));
    const p = invokeValidated("slow_m", v.object({ ok: v.literal(true) }));
    const assertion = expect(p).rejects.toBeInstanceOf(RpcTimeoutError);
    await vi.advanceTimersByTimeAsync(DEFAULT_RPC_TIMEOUT_MS + 10);
    await assertion;
  });

  it("covers RecentTab key fallbacks and skeleton state", () => {
    const sk = render(
      <RecentTab recentlyPlayed={[]} loadingContent onPlayTrack={vi.fn()} onToggleLike={vi.fn()} onOpenActions={vi.fn()} />,
    );
    sk.unmount();

    const items = [
      { name: "A", _rowKey: "rk" },
      { name: "B", uri: "u1" },
      { name: "C", id: "id1" },
      { name: "D" },
    ] as unknown as TrackItem[];
    const r = render(
      <RecentTab recentlyPlayed={items} loadingContent={false} onPlayTrack={vi.fn()} onToggleLike={vi.fn()} onOpenActions={vi.fn()} />,
    );
    expect(r.getByText("Recent")).toBeTruthy();
    r.unmount();
  });

  it("covers ControlsChordsCategory voice search card status, sources, small warning, and model actions", async () => {
    mockRpc.getVoiceSearchStatus.mockResolvedValueOnce({ engine: "whisper", model_installed: true });
    mockRpc.listVoiceSources.mockResolvedValueOnce({
      sources: [{ name: "mic1", description: "Mic 1" }, { name: "mic2" }, {}],
    });
    mockRpc.downloadVoiceModel.mockResolvedValueOnce({ ok: false, error: "dl fail" });
    mockRpc.deleteVoiceModel.mockResolvedValueOnce({ ok: true });

    const showToast = vi.fn();
    const updateSetting = vi.fn().mockResolvedValue(undefined);
    const c = {
      localSettings: { voice_search_model: "small", voice_search_enabled: true },
      effectiveFeatureStatuses: {},
      updateSetting,
    } as unknown as ReturnType<typeof useSettingsTabController>;

    const r = render(<ControlsChordsCategory status={null} c={c} t={tStub} currentChordBindings={{}} handleSaveChordBindings={vi.fn().mockResolvedValue(true)} showToast={showToast} refreshStatus={vi.fn()} />);
    expect(await r.findByTestId("voice-model-small-warning")).toBeTruthy();
    advanceClickClock();
    fireEvent.click(r.getByTestId("voice-model-download-btn"));
    advanceClickClock();
    fireEvent.click(r.getByTestId("voice-model-delete-btn"));
    r.unmount();
    mockRpc.getVoiceSearchStatus.mockRejectedValueOnce(new Error("no engine"));
    mockRpc.listVoiceSources.mockRejectedValueOnce(new Error("no mics"));
    const r2 = render(<ControlsChordsCategory status={null} c={c} t={tStub} currentChordBindings={{}} handleSaveChordBindings={vi.fn().mockResolvedValue(true)} showToast={showToast} refreshStatus={vi.fn()} />);
    expect(await r2.findByTestId("voice-search-engine-status")).toBeTruthy();
    r2.unmount();
  });

  it("covers SettingsTab search, clear, pill click while searching, and trigger cycling", () => {
    const status = {
      track_meta: { image_url: "http://127.0.0.1/c.png" },
      settings: {},
    } as unknown as StatusResponse;
    const r = render(
      <SettingsTab
        status={status}
        ecoStatus={null}
        refreshStatus={vi.fn()}
        showToast={vi.fn()}
        onLaunchOnboarding={vi.fn()}
      />,
    );
    const input = r.getByTestId("settings-search-input").querySelector("input") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "zzzz-no-match-zzzz" } });
    expect(r.getByTestId("settings-search-empty")).toBeTruthy();
    advanceClickClock();
    fireEvent.click(r.getByTestId("settings-search-clear-btn"));
    expect(r.queryByTestId("settings-search-results")).toBeNull();

    fireEvent.change(input, { target: { value: "voice" } });
    expect(r.getByTestId("settings-search-results")).toBeTruthy();
    advanceClickClock();
    fireEvent.click(r.getByTestId("settings-category-pill-general"));
    expect(r.getByTestId("settings-category-panel-general")).toBeTruthy();
    r.unmount();
  });
});
