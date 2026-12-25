import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const eventListeners = new Map<string, (...args: unknown[]) => unknown>();
const showModalMock = vi.fn();
const dispatchNotificationMock = vi.fn();
const getNotificationChannelMock = vi.fn(() => "silent_banner");
const syncNotificationChannelPrefsMock = vi.fn();
const resetNotificationPrefsForTestsMock = vi.fn();
const fetchWithQueueAndCacheMock = vi.fn();
const syncThemeFromStateMock = vi.fn().mockResolvedValue(undefined);
const setUiLanguageMock = vi.fn();
const playNotificationChimeMock = vi.fn();

const { rpcMock } = vi.hoisted(() => ({
  rpcMock: {
    startLibrespot: vi.fn(),
    stopLibrespot: vi.fn(),
    getStatus: vi.fn(),
    startOAuth: vi.fn(),
    getAuthStatus: vi.fn(),
    getPendingClientId: vi.fn(),
    confirmPendingClientId: vi.fn(),
    rejectPendingClientId: vi.fn(),
    controlPlayback: vi.fn().mockResolvedValue({ ok: true }),
    setVolume: vi.fn().mockResolvedValue({ ok: true }),
    seekPlayback: vi.fn(),
    setShuffle: vi.fn(),
    setRepeat: vi.fn(),
    toggleLikeTrack: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
    getDevices: vi.fn(),
    transferPlayback: vi.fn(),
    setSetting: vi.fn().mockResolvedValue({ ok: true }),
    triggerDucking: vi.fn(),
    getDuckingState: vi.fn(),
    handleAppLifetimeEvent: vi.fn(),
    bindCurrentMusicToGame: vi.fn(),
    quickPlayPinned: vi.fn().mockResolvedValue({ ok: true }),
    getLyrics: vi.fn(),
    getTrackLyricsOffset: vi.fn(),
    restoreBookmark: vi.fn(),
    dismissBookmark: vi.fn(),
    setPlaybackSpeed: vi.fn(),
    setTravelMode: vi.fn(),
    replayOfflineMutations: vi.fn(),
    clearOfflineOutbox: vi.fn(),
    getOfflineOutboxState: vi.fn(),
    getSteamosMode: vi.fn(),
    startVoiceSearch: vi.fn().mockResolvedValue({ ok: true, action: "starting" }),
  },
}));

vi.mock("@decky/ui", () => ({
  showModal: (...args: unknown[]) => showModalMock(...args),
}));

vi.mock("@decky/api", () => ({
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
    eventListeners.set(event, cb);
    return { event, cb };
  }),
  removeEventListener: vi.fn(),
}));

vi.mock("./rpcClient", () => ({
  rpcClient: rpcMock,
}));

vi.mock("../app/modal/DeckifyExpandedModal", () => ({
  DeckifyExpandedModal: () => null,
}));

vi.mock("./notifications", () => ({
  dispatchNotification: (...args: unknown[]) => dispatchNotificationMock(...args),
  getNotificationChannel: () => getNotificationChannelMock(),
  resetNotificationPrefsForTests: () => resetNotificationPrefsForTestsMock(),
  syncNotificationChannelPrefs: (...args: unknown[]) => syncNotificationChannelPrefsMock(...args),
}));

vi.mock("../shared/components/imagePipeline", () => {
  const imgMemoryCache = new Map<string, string>();
  return {
    imgMemoryCache,
    fetchWithQueueAndCache: (...args: unknown[]) => fetchWithQueueAndCacheMock(...args),
    isSafeDirectImageUrl: (u: string) => u.startsWith("data:image/png;base64,"),
    isSafeFetchableImageUrl: (u: string) => u.startsWith("https://i.scdn.co/"),
  };
});

vi.mock("../shared/components/DeckifyImage", () => ({
  DeckifyImage: () => null,
}));

vi.mock("../shared/utils/chime", () => ({
  playNotificationChime: (...args: unknown[]) => playNotificationChimeMock(...args),
}));

vi.mock("./themeBus", () => ({
  syncThemeFromState: (...args: unknown[]) => syncThemeFromStateMock(...args),
}));

vi.mock("../i18n", () => ({
  setUiLanguage: (...args: unknown[]) => setUiLanguageMock(...args),
}));

import {
  applyThemeBusSync,
  handleAudioSinkEvent,
  handleSteamosModeChanged,
  handleTrackMetadataNotification,
  openExpandedView,
  resetModuleRuntimeState,
  resolveCachedArtworkSync,
  resolveProxiedArtworkAsync,
  runtimeState,
  setActiveGameState,
  setupChordListener,
  syncLibrespotEvent,
  syncNotificationSettings,
  syncRuntimeStatus,
  unregisterHandle,
} from "./pluginRuntime";
import { GAMEPAD_BUTTON, setChordRecordingActive } from "./chords";
import { imgMemoryCache } from "../shared/components/imagePipeline";

describe("pluginRuntime.tsx gap coverage", () => {
  beforeEach(() => {
    eventListeners.clear();
    imgMemoryCache.clear();
    showModalMock.mockReset();
    dispatchNotificationMock.mockReset();
    getNotificationChannelMock.mockReset().mockReturnValue("silent_banner");
    syncNotificationChannelPrefsMock.mockReset();
    fetchWithQueueAndCacheMock.mockReset().mockResolvedValue("data:image/png;base64,fetched");
    syncThemeFromStateMock.mockReset().mockResolvedValue(undefined);
    setUiLanguageMock.mockReset();
    playNotificationChimeMock.mockReset();
    rpcMock.getStatus.mockReset().mockResolvedValue({ ok: true, volume: 50 });
    rpcMock.setVolume.mockReset().mockResolvedValue({ ok: true });
    rpcMock.toggleLikeTrack.mockReset().mockResolvedValue({ ok: true, is_liked: true });
    rpcMock.quickPlayPinned.mockReset().mockResolvedValue({ ok: true });
    rpcMock.setSetting.mockReset().mockResolvedValue({ ok: true });
    rpcMock.startVoiceSearch.mockReset().mockResolvedValue({ ok: true });
    resetModuleRuntimeState();
    delete (window as unknown as Record<string, unknown>).SteamClient;
    delete (window as unknown as Record<string, unknown>).GamepadNavTree;
    delete (window as unknown as Record<string, unknown>).FocusNavController;
  });

  afterEach(() => {
    resetModuleRuntimeState();
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("handles openExpandedView throw recovery and activeGameListeners", () => {
    showModalMock.mockImplementationOnce(() => {
      throw new Error("modal boom");
    });
    openExpandedView();
    expect(runtimeState.bigOpen).toBe(false);

    const listener = vi.fn();
    setActiveGameState(123);
    expect(runtimeState.currentRunningAppId).toBe(123);
    expect(listener).not.toHaveBeenCalled();
  });

  it("handles syncNotificationSettings, syncRuntimeStatus, syncLibrespotEvent, and applyThemeBusSync error", async () => {
    syncThemeFromStateMock.mockRejectedValueOnce(new Error("theme fail"));
    syncNotificationSettings({
      toast_enabled: true,
      toast_sound_enabled: true,
      silent_banner_enabled: false,
      gamepad_chords_enabled: true,
      overlay_lyrics_enabled: true,
      accent_theme: "steamos_blue",
      ui_language: "nl",
      pinned_playlists: [{ name: "One", uri: "spotify:playlist:1", type: "playlist" }],
    });
    expect(setUiLanguageMock).toHaveBeenCalledWith("nl");

    syncRuntimeStatus({ ok: false } as never);
    syncRuntimeStatus({
      ok: true,
      track: null,
      is_playing: false,
      volume: 65,
      context_uri: "spotify:playlist:1",
      eco_status: { animations_suspended: true },
    } as never);
    expect(runtimeState.cachedVolume).toBe(65);
    expect(runtimeState.cachedAnimationsSuspended).toBe(true);

    // Calling again hits memoized nextKey === lastThemeSyncKey branch
    applyThemeBusSync();

    syncLibrespotEvent(null);
    syncLibrespotEvent({ event: "playing", volume: 80 });
    expect(runtimeState.cachedVolume).toBe(80);
    syncLibrespotEvent({ event: "paused" });
    syncLibrespotEvent({ event: "stopped" });
    syncLibrespotEvent({ event: "session_disconnected" });
  });

  it("handles track metadata notifications (banner chime, toast, off, invalid, dedup)", async () => {
    await handleTrackMetadataNotification(null);
    await handleTrackMetadataNotification({ name: "" });

    syncNotificationSettings({ toast_enabled: true, toast_sound_enabled: true });
    getNotificationChannelMock.mockReturnValue("silent_banner");
    await handleTrackMetadataNotification({
      track_id: "t1",
      name: "Song 1",
      artist: "Artist 1",
      artwork_url: "https://i.scdn.co/1.jpg",
    });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(1);
    const req = dispatchNotificationMock.mock.calls[0][0] as { onBannerChime?: () => void };
    req.onBannerChime?.();
    expect(playNotificationChimeMock).toHaveBeenCalled();

    // Dedup same track id
    await handleTrackMetadataNotification({ track_id: "t1", name: "Song 1" });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(1);

    // Channel "toast" with direct data URI artwork
    getNotificationChannelMock.mockReturnValue("toast");
    await handleTrackMetadataNotification({
      track_id: "t2",
      name: "Song 2",
      artwork_url: "data:image/png;base64,abc",
    });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(2);

    // Channel "off"
    getNotificationChannelMock.mockReturnValue("off");
    await handleTrackMetadataNotification({ track_id: "t3", name: "Song 3" });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(2);

    // toast_enabled false
    syncNotificationSettings({ toast_enabled: false });
    getNotificationChannelMock.mockReturnValue("silent_banner");
    await handleTrackMetadataNotification({ track_id: "t4", name: "Song 4" });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(2);
  });

  it("covers chord listener controller messages, state changes, input source, voice states, and resume", async () => {
    let inputCb!: (arg0: unknown, arg1?: unknown, arg2?: unknown) => void;
    let resumeCb!: () => void;
    const unregA = vi.fn();
    const unregB = { unregister: vi.fn() };
    const unregC = { Unregister: vi.fn() };
    unregisterHandle(unregA);
    unregisterHandle(unregB);
    unregisterHandle(unregC);
    expect(unregA).toHaveBeenCalled();
    expect(unregB.unregister).toHaveBeenCalled();
    expect(unregC.Unregister).toHaveBeenCalled();

    syncNotificationSettings({
      gamepad_chords_enabled: true,
      pinned_playlists: [{ name: "Chill", uri: "spotify:playlist:1", type: "playlist" }],
      gamepad_chord_bindings: {
        previous: [GAMEPAD_BUTTON.REAR_LEFT_UPPER],
        next: [GAMEPAD_BUTTON.REAR_RIGHT_UPPER],
        play_pause: [GAMEPAD_BUTTON.REAR_LEFT_LOWER],
        volume_up: [GAMEPAD_BUTTON.REAR_RIGHT_LOWER],
        volume_down: [GAMEPAD_BUTTON.LPAD_CLICK],
        toggle_like: [GAMEPAD_BUTTON.RPAD_CLICK],
        cycle_pinned: [GAMEPAD_BUTTON.LSTICK_CLICK],
        toggle_lyrics: [GAMEPAD_BUTTON.RSTICK_CLICK],
        voice_search: [GAMEPAD_BUTTON.TRIGGER_LEFT],
        pocket_mode: [GAMEPAD_BUTTON.TRIGGER_RIGHT],
      },
    });

    (window as unknown as Record<string, unknown>).SteamClient = {
      Input: {
        RegisterForControllerInputMessages: (cb: typeof inputCb) => {
          inputCb = cb;
          return () => {};
        },
      },
      System: {
        RegisterForOnResumeFromSuspend: (cb: typeof resumeCb) => {
          resumeCb = cb;
          return { unregister: () => {} };
        },
      },
    };

    const cleanup = setupChordListener();
    expect(typeof cleanup).toBe("function");

    // Fire array message & scalar message forms
    inputCb([{ nA: 44, bS: true }, null, { nA: "bad", bS: true }]); // L4 down -> previous
    inputCb(0, 44, false); // L4 up
    inputCb(0, 45, true); // R4 down -> next
    inputCb(0, 45, false);
    inputCb(0, 32, true); // L5 down -> play_pause
    inputCb(0, 32, false);
    inputCb(0, 33, true); // R5 down -> volume_up
    inputCb(0, 33, false);
    inputCb(0, 37, true); // LPad click -> volume_down
    inputCb(0, 37, false);
    inputCb(0, 39, true); // RPad click -> toggle_like (no track -> error toast)
    inputCb(0, 39, false);
    inputCb(0, 41, true); // R3 -> toggle_lyrics
    inputCb(0, 41, false);
    inputCb(0, 25, true); // L3 -> cycle_pinned
    inputCb(0, 25, false);
    inputCb(0, 28, true); // L2 -> voice_search
    inputCb(0, 28, false);
    inputCb(0, 29, true); // R2 -> pocket_mode
    inputCb(0, 29, false);

    // Backend invalid & valid controller_input events
    const backendCb = eventListeners.get("controller_input")!;
    backendCb(null);
    backendCb({ button: 999, pressed: true });
    backendCb({ button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: true });

    // Voice search state payloads
    const voiceCb = eventListeners.get("voice_search_state")!;
    voiceCb(null);
    voiceCb({ source: "other", state: "listening" });
    voiceCb({ source: "chord", state: "listening" });
    voiceCb({ source: "chord", state: "transcribing" });
    voiceCb({ source: "chord", reason: "unavailable" });
    voiceCb({ source: "chord", action: "played", query: "Jazz" });
    voiceCb({ source: "chord", action: "played" });
    voiceCb({ source: "chord", action: "pause" });

    // Recording active suppresses chord
    setChordRecordingActive(true);
    inputCb(0, 44, true);
    setChordRecordingActive(false);

    // Resume callback
    resumeCb();

    await Promise.resolve();
    await Promise.resolve();
    cleanup?.();
  });

  it("covers ControllerStateChanges fallback, artwork helpers, audio sink events, and steamos mode", async () => {
    let stateCb!: (states: unknown) => void;
    (window as unknown as Record<string, unknown>).SteamClient = {
      Input: {
        RegisterForControllerStateChanges: (cb: typeof stateCb) => {
          stateCb = cb;
          return { Unregister: () => {} };
        },
      },
    };
    const cleanup = setupChordListener();
    stateCb({ nControllerIndex: 0, ulButtons: "invalid" });
    stateCb([{ unControllerIndex: 1, ulButtons: 1n << BigInt(GAMEPAD_BUTTON.OK) }]);
    stateCb([{ unControllerIndex: 1, ulButtons: 0n }]);
    cleanup?.();

    // Artwork helpers
    expect(resolveCachedArtworkSync("")).toBeNull();
    expect(resolveCachedArtworkSync("javascript:alert(1)")).toBeNull();
    expect(resolveCachedArtworkSync("data:image/png;base64,ok")).toBe("data:image/png;base64,ok");
    imgMemoryCache.set("https://i.scdn.co/cached.jpg", "data:image/png;base64,c");
    expect(resolveCachedArtworkSync("https://i.scdn.co/cached.jpg")).toBe("data:image/png;base64,c");
    expect(resolveCachedArtworkSync("https://i.scdn.co/miss.jpg")).toBeNull();

    expect(await resolveProxiedArtworkAsync("")).toBeNull();
    expect(await resolveProxiedArtworkAsync("javascript:bad")).toBeNull();
    expect(await resolveProxiedArtworkAsync("data:image/png;base64,ok")).toBe("data:image/png;base64,ok");
    expect(await resolveProxiedArtworkAsync("https://i.scdn.co/cached.jpg")).toBe("data:image/png;base64,c");
    expect(await resolveProxiedArtworkAsync("https://i.scdn.co/miss.jpg")).toBe("data:image/png;base64,fetched");

    // Audio sink events
    handleAudioSinkEvent(null);
    handleAudioSinkEvent({ type: "other" });
    handleAudioSinkEvent({ type: "disconnected", sink: "bt1" });
    handleAudioSinkEvent({ type: "disconnected", sink: "bt1" }); // deduped
    handleAudioSinkEvent({ type: "connected", sink_name: "Headphones" });
    handleAudioSinkEvent({ type: "custom", message: "Custom message" });

    // steamos mode changed
    handleSteamosModeChanged(null);
    handleSteamosModeChanged({ mode: "invalid" });
    handleSteamosModeChanged({ mode: "desktop" });
    expect(runtimeState.steamosMode).toBe("desktop");
  });
});
