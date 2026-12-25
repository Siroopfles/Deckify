import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const eventListeners = new Map<string, (...args: unknown[]) => unknown>();
const addEventListenerMock = vi.fn((event: string, cb: (...args: unknown[]) => unknown) => {
  eventListeners.set(event, cb);
  return { event, cb };
});
const removeEventListenerMock = vi.fn();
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
  addEventListener: (...args: unknown[]) =>
    addEventListenerMock(...(args as [string, (...cbArgs: unknown[]) => unknown])),
  removeEventListener: (...args: unknown[]) => removeEventListenerMock(...args),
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
  activeGameListeners,
  applyThemeBusSync,
  handleAudioSinkEvent,
  handleSteamosModeChanged,
  handleTrackMetadataNotification,
  modalOpenListeners,
  openExpandedView,
  resetModuleRuntimeState,
  resolveCachedArtworkSync,
  resolveProxiedArtworkAsync,
  runtimeState,
  setActiveGameState,
  setupChordListener,
  steamosModeListeners,
  syncLibrespotEvent,
  syncNotificationSettings,
  syncRuntimeStatus,
  unregisterHandle,
} from "./pluginRuntime";
import { GAMEPAD_BUTTON, MAX_BUTTON_ID, setChordRecordingActive } from "./chords";
import { imgMemoryCache } from "../shared/components/imagePipeline";
import type { StatusResponse } from "../contracts/types";

interface WinMutable {
  SteamClient?: unknown;
  GamepadNavTree?: unknown;
  FocusNavController?: unknown;
}

const getWin = (): WinMutable => window as unknown as WinMutable;

const flushMicrotasks = async (rounds = 6): Promise<void> => {
  for (let i = 0; i < rounds; i++) {
    await Promise.resolve();
  }
};

describe("pluginRuntime.tsx r12 comprehensive coverage", () => {
  beforeEach(() => {
    eventListeners.clear();
    imgMemoryCache.clear();
    activeGameListeners.clear();
    modalOpenListeners.clear();
    steamosModeListeners.clear();

    addEventListenerMock.mockClear();
    addEventListenerMock.mockImplementation(
      (event: string, cb: (...args: unknown[]) => unknown) => {
        eventListeners.set(event, cb);
        return { event, cb };
      },
    );
    removeEventListenerMock.mockReset();
    showModalMock.mockReset();
    dispatchNotificationMock.mockReset();
    getNotificationChannelMock.mockReset().mockReturnValue("silent_banner");
    syncNotificationChannelPrefsMock.mockReset();
    resetNotificationPrefsForTestsMock.mockReset();
    fetchWithQueueAndCacheMock.mockReset().mockResolvedValue("data:image/png;base64,fetched");
    syncThemeFromStateMock.mockReset().mockResolvedValue(undefined);
    setUiLanguageMock.mockReset();
    playNotificationChimeMock.mockReset();

    rpcMock.getStatus.mockReset().mockResolvedValue({ ok: true, volume: 50 });
    rpcMock.setVolume.mockReset().mockResolvedValue({ ok: true });
    rpcMock.controlPlayback.mockReset().mockResolvedValue({ ok: true });
    rpcMock.toggleLikeTrack.mockReset().mockResolvedValue({ ok: true, is_liked: true });
    rpcMock.quickPlayPinned.mockReset().mockResolvedValue({ ok: true });
    rpcMock.setSetting.mockReset().mockResolvedValue({ ok: true });
    rpcMock.startVoiceSearch.mockReset().mockResolvedValue({ ok: true, action: "starting" });

    resetModuleRuntimeState();
    dispatchNotificationMock.mockClear();
    delete getWin().SteamClient;
    delete getWin().GamepadNavTree;
    delete getWin().FocusNavController;
  });

  afterEach(() => {
    vi.useRealTimers();
    activeGameListeners.clear();
    modalOpenListeners.clear();
    steamosModeListeners.clear();
    resetModuleRuntimeState();
    dispatchNotificationMock.mockClear();
    delete getWin().SteamClient;
    delete getWin().GamepadNavTree;
    delete getWin().FocusNavController;
  });

  it("notifies activeGameListeners, modalOpenListeners, and handles openExpandedView closeModal & re-entry", () => {
    const gameListener = vi.fn();
    activeGameListeners.add(gameListener);
    setActiveGameState(1091500);
    expect(runtimeState.currentRunningAppId).toBe(1091500);
    expect(gameListener).toHaveBeenCalledWith(1091500);

    const modalListener = vi.fn();
    modalOpenListeners.add(modalListener);

    openExpandedView();
    expect(runtimeState.bigOpen).toBe(true);
    expect(showModalMock).toHaveBeenCalledTimes(1);
    expect(modalListener).toHaveBeenCalledWith(true);

    // Calling while already open returns early without opening a second modal
    openExpandedView();
    expect(showModalMock).toHaveBeenCalledTimes(1);

    // Invoke closeModal prop on the rendered element
    const modalEl = showModalMock.mock.calls[0][0] as { props: { closeModal: () => void } };
    modalEl.props.closeModal();
    expect(runtimeState.bigOpen).toBe(false);
    expect(modalListener).toHaveBeenLastCalledWith(false);
  });

  it("handles openExpandedView throwing error and logs warning", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    showModalMock.mockImplementationOnce(() => {
      throw new Error("boom");
    });

    openExpandedView();

    expect(runtimeState.bigOpen).toBe(false);
    expect(warnSpy).toHaveBeenCalled();
    warnSpy.mockRestore();
  });

  it("syncs settings, tracks, theme bus error, and librespot events across all branches", async () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    syncThemeFromStateMock.mockRejectedValueOnce(new Error("theme error"));

    syncNotificationSettings(null);
    syncNotificationSettings({
      toast_enabled: false,
      toast_sound_enabled: true,
      silent_banner_enabled: false,
      gamepad_chords_enabled: false,
      overlay_lyrics_enabled: true,
      accent_theme: "dynamic_album",
      ui_language: "" as never,
      pinned_playlists: [
        { name: "P1", uri: "spotify:playlist:1", type: "playlist" },
        { name: "P2", uri: "spotify:playlist:2", type: "playlist" },
      ],
      gamepad_chord_bindings: {
        previous: [GAMEPAD_BUTTON.REAR_LEFT_UPPER],
      },
    });
    expect(setUiLanguageMock).not.toHaveBeenCalled();
    expect(runtimeState.cachedOverlayLyricsEnabled).toBe(true);

    syncNotificationSettings({
      accent_theme: "spotify_green",
      ui_language: "en",
    });
    expect(setUiLanguageMock).toHaveBeenCalledWith("en");

    syncRuntimeStatus(null);
    syncRuntimeStatus({
      track_meta: {
        id: "meta-1",
        name: "Track Meta",
        artist: "Artist M",
        image_url: "https://i.scdn.co/meta.jpg",
        is_liked: true,
      },
      is_playing: true,
      volume: 42,
      context_uri: null,
      eco_status: { animations_suspended: false },
    } as StatusResponse);

    expect(runtimeState.cachedArtworkUrl).toBe("https://i.scdn.co/meta.jpg");
    expect(runtimeState.cachedIsLiked).toBe(true);
    expect(runtimeState.cachedVolume).toBe(42);
    expect(runtimeState.cachedContextUri).toBeNull();

    // syncLiked: false leaves cachedIsLiked intact
    syncRuntimeStatus(
      {
        track: { track_id: "t2", name: "T2", is_liked: false },
        is_liked: false,
      } as StatusResponse,
      { syncLiked: false },
    );
    expect(runtimeState.cachedIsLiked).toBe(true);

    // Calling applyThemeBusSync again hits identical key memoization
    applyThemeBusSync();
    await flushMicrotasks();
    expect(debugSpy).toHaveBeenCalled();
    debugSpy.mockRestore();

    syncLibrespotEvent(undefined);
    syncLibrespotEvent({ event: "started", volume: 77 });
    expect(runtimeState.cachedVolume).toBe(77);
    syncLibrespotEvent({ event: "unknown", volume: "bad" });
    expect(runtimeState.cachedVolume).toBe(77);
  });

  it("handles track metadata notifications including silent_banner, toast, artwork fallback, and stale races", async () => {
    // Silent banner with sound disabled (onBannerChime undefined)
    syncNotificationSettings({ toast_enabled: true, toast_sound_enabled: false });
    getNotificationChannelMock.mockReturnValue("silent_banner");
    await handleTrackMetadataNotification({
      track_id: "sb-1",
      name: "Banner Track",
      artwork_url: "https://i.scdn.co/banner.jpg",
    });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(1);
    const firstReq = dispatchNotificationMock.mock.calls[0][0] as {
      secondaryText?: string;
      onBannerChime?: () => void;
    };
    expect(firstReq.secondaryText).toBeUndefined();
    expect(firstReq.onBannerChime).toBeUndefined();

    // Track switch resets cachedIsLiked when new meta omits is_liked
    runtimeState.cachedIsLiked = true;
    await handleTrackMetadataNotification({
      track_id: "sb-2",
      name: "Banner Track 2",
      artist: "Someone",
    });
    expect(runtimeState.cachedIsLiked).toBe(false);

    // Toast with sound enabled and no artwork -> FaSpotify logo and sound: 1
    syncNotificationSettings({ toast_enabled: true, toast_sound_enabled: true });
    getNotificationChannelMock.mockReturnValue("toast");
    await handleTrackMetadataNotification({
      id: "toast-1",
      name: "Toast Song",
      is_liked: true,
    });
    expect(runtimeState.cachedIsLiked).toBe(true);
    const toastReq = dispatchNotificationMock.mock.calls[2][0] as {
      text: string;
      sound?: number;
      onClick?: () => void;
    };
    expect(toastReq.text).toBe("Deckify");
    expect(toastReq.sound).toBe(1);
    toastReq.onClick?.();
    expect(runtimeState.bigOpen).toBe(true);
    resetModuleRuntimeState();
    dispatchNotificationMock.mockClear();

    // Stale race after backendGetStatus resolves
    let resolveFirstStatus!: (v: StatusResponse) => void;
    rpcMock.getStatus
      .mockImplementationOnce(
        () =>
          new Promise<StatusResponse>((resolve) => {
            resolveFirstStatus = resolve;
          }),
      )
      .mockResolvedValueOnce({ ok: true, volume: 50 } as unknown as StatusResponse);

    getNotificationChannelMock.mockReturnValue("toast");
    const firstCall = handleTrackMetadataNotification({ track_id: "race-1", name: "Race 1" });
    const secondCall = handleTrackMetadataNotification({ track_id: "race-2", name: "Race 2" });
    await secondCall;
    resolveFirstStatus({ ok: true, volume: 10 } as unknown as StatusResponse);
    await firstCall;
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(1);
    expect((dispatchNotificationMock.mock.calls[0][0] as { title: string }).title).toBe("Race 2");

    // Stale race after resolveProxiedArtworkAsync resolves
    let resolveFirstArt!: (v: string | null) => void;
    fetchWithQueueAndCacheMock.mockImplementationOnce(
      () =>
        new Promise<string | null>((resolve) => {
          resolveFirstArt = resolve;
        }),
    );
    const artRace1 = handleTrackMetadataNotification({
      track_id: "art-1",
      name: "Art 1",
      artwork_url: "https://i.scdn.co/slow.jpg",
    });
    await flushMicrotasks();
    const artRace2 = handleTrackMetadataNotification({
      track_id: "art-2",
      name: "Art 2",
    });
    await artRace2;
    resolveFirstArt("data:image/png;base64,late");
    await artRace1;
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(2);
    expect((dispatchNotificationMock.mock.calls[1][0] as { title: string }).title).toBe("Art 2");
  });

  it("handles chord actions: volume clamping/errors, like rollback/skip, pinned cycling/rollback, lyrics toggle/rollback, voice search", async () => {
    let inputCb!: (arg0: unknown, arg1?: unknown, arg2?: unknown) => void;
    syncNotificationSettings({
      gamepad_chords_enabled: true,
      pinned_playlists: [
        { name: "First", uri: "spotify:playlist:1", type: "playlist" },
        { name: "Second", uri: "spotify:playlist:2", type: "playlist" },
      ],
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

    getWin().SteamClient = {
      Input: {
        RegisterForControllerInputMessages: (cb: typeof inputCb) => {
          inputCb = cb;
          return null;
        },
      },
    };

    const cleanup = setupChordListener();
    const press = (nA: number) => {
      inputCb(0, nA, true);
      inputCb(0, nA, false);
    };

    // previous / next / play_pause rejections are swallowed
    rpcMock.controlPlayback.mockRejectedValue(new Error("rpc fail"));
    press(44); // previous
    press(45); // next
    press(32); // play_pause (playing)
    press(32); // play_pause (paused)
    await flushMicrotasks();

    // volume_up when getStatus rejects -> uses cachedVolume, clamps at 100
    runtimeState.cachedVolume = 98;
    rpcMock.getStatus.mockRejectedValueOnce(new Error("status down"));
    rpcMock.setVolume.mockRejectedValueOnce(new Error("vol down"));
    press(33); // volume_up
    await flushMicrotasks();
    expect(runtimeState.cachedVolume).toBe(100);

    // volume_down clamping at 0
    rpcMock.getStatus.mockResolvedValueOnce({ ok: true, volume: 2 });
    press(37); // volume_down
    await flushMicrotasks();
    expect(runtimeState.cachedVolume).toBe(0);

    // toggle_like: fetches track from status, succeeds without boolean is_liked -> uses nextLiked
    rpcMock.getStatus.mockResolvedValueOnce({
      ok: true,
      track: { track_id: "like-1", name: "Like Me" },
    });
    rpcMock.toggleLikeTrack.mockResolvedValueOnce({ ok: true });
    press(39); // toggle_like
    await flushMicrotasks();
    expect(runtimeState.cachedIsLiked).toBe(true);

    // toggle_like: unlike fails -> rolls back to true and notifies error
    rpcMock.toggleLikeTrack.mockResolvedValueOnce({ ok: false });
    press(39); // toggle_like
    await flushMicrotasks();
    expect(runtimeState.cachedIsLiked).toBe(true);
    expect(dispatchNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({
        text: "Couldn't update Liked Songs — try again",
        tone: "error",
      }),
    );

    // toggle_like: track skipped mid-flight does not roll back new track's state
    let rejectLike!: (e: Error) => void;
    rpcMock.toggleLikeTrack.mockImplementationOnce(
      () =>
        new Promise((_, reject) => {
          rejectLike = reject;
        }),
    );
    press(39); // toggle_like on like-1
    await flushMicrotasks(2);
    syncRuntimeStatus({
      track: { track_id: "like-2", name: "Skipped To", is_liked: true },
    } as StatusResponse);
    rejectLike(new Error("network"));
    await flushMicrotasks();
    expect(runtimeState.cachedIsLiked).toBe(true);

    // cycle_pinned: cycles through pinned playlists and rolls back on failure
    runtimeState.cachedContextUri = "spotify:playlist:1";
    rpcMock.quickPlayPinned.mockResolvedValueOnce({ ok: true });
    press(25); // cycle_pinned -> Second
    await flushMicrotasks();
    expect(runtimeState.cachedContextUri).toBe("spotify:playlist:2");

    rpcMock.quickPlayPinned.mockResolvedValueOnce({ ok: false });
    press(25); // cycle_pinned -> First (fails, rolls back to Second)
    await flushMicrotasks();
    expect(runtimeState.cachedContextUri).toBe("spotify:playlist:2");

    // Empty pinned playlists
    syncNotificationSettings({ pinned_playlists: [] });
    press(25);
    await flushMicrotasks();
    expect(dispatchNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ text: "No pinned playlists" }),
    );

    // toggle_lyrics: on -> off -> rollback on error
    rpcMock.setSetting.mockResolvedValueOnce({ ok: true });
    press(41); // toggle_lyrics -> On
    await flushMicrotasks();
    expect(runtimeState.cachedOverlayLyricsEnabled).toBe(true);

    rpcMock.setSetting.mockResolvedValueOnce({ ok: false });
    press(41); // toggle_lyrics -> fails, stays On
    await flushMicrotasks();
    expect(runtimeState.cachedOverlayLyricsEnabled).toBe(true);
    expect(dispatchNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Couldn't save lyrics setting", tone: "error" }),
    );

    // voice_search: ok:false with message, ok:false empty message, stopping, throws
    rpcMock.startVoiceSearch.mockResolvedValueOnce({ ok: false, error: "Custom mic err" });
    press(28);
    await flushMicrotasks();
    expect(dispatchNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Custom mic err" }),
    );

    rpcMock.startVoiceSearch.mockResolvedValueOnce({ ok: false });
    press(28);
    await flushMicrotasks();
    expect(dispatchNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Microphone or whisper-cli unavailable" }),
    );

    rpcMock.startVoiceSearch.mockResolvedValueOnce({ ok: true, action: "stopping" });
    press(28);
    await flushMicrotasks();
    expect(dispatchNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Processing..." }),
    );

    rpcMock.startVoiceSearch.mockRejectedValueOnce(new Error("boom"));
    press(28);
    await flushMicrotasks();

    // pocket_mode dispatches window CustomEvent
    const pocketSpy = vi.fn();
    window.addEventListener("deckify:pocket_mode_toggle", pocketSpy);
    press(29);
    await flushMicrotasks();
    expect(pocketSpy).toHaveBeenCalledTimes(1);
    window.removeEventListener("deckify:pocket_mode_toggle", pocketSpy);

    // Invalid scalar / unmapped button messages ignored safely
    inputCb(0, "bad", true);
    inputCb(0, 99999, true);
    inputCb([{ nA: 99999, bS: true }]);

    cleanup?.();
  });

  it("covers fallback subscribers, dedup, error paths, voice actions, and throwing cleanup", () => {
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});
    let downCb: ((btn: number) => void) | undefined;
    let upCb: ((btn: number) => void) | undefined;

    // Force RegisterForControllerInputMessages and RegisterForControllerStateChanges to throw
    // so setupChordListener falls through to FocusNavController input source.
    getWin().SteamClient = {
      Input: {
        RegisterForControllerInputMessages: () => {
          throw new Error("input unavailable");
        },
        RegisterForControllerStateChanges: () => {
          throw new Error("state unavailable");
        },
      },
      System: {
        RegisterForOnResumeFromSuspend: () => {
          throw new Error("resume unavailable");
        },
      },
    };
    getWin().FocusNavController = {
      m_rgGamepadInputSources: [
        {
          RegisterForGamepadButtonDown: (cb: (btn: number) => void) => {
            downCb = cb;
            return () => {
              throw new Error("cleanup boom");
            };
          },
          RegisterForGamepadButtonUp: (cb: (btn: number) => void) => {
            upCb = cb;
            return { unregister: () => {} };
          },
        },
      ],
    };

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));

    const cleanup = setupChordListener();
    expect(typeof downCb).toBe("function");
    expect(typeof upCb).toBe("function");

    // Dedup frontend vs backend within 50ms
    downCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
    const backendCb = eventListeners.get("controller_input")!;
    backendCb({ button: GAMEPAD_BUTTON.REAR_LEFT_UPPER, pressed: true });
    backendCb({ button: 0, pressed: true });
    backendCb({ button: MAX_BUTTON_ID + 1, pressed: true });
    backendCb({ button: 1.5, pressed: true });
    backendCb({ button: 1, pressed: "nope" });

    // Button up after advancing time
    vi.advanceTimersByTime(60);
    upCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);

    // Remaining voice_search_state branches
    const voiceCb = eventListeners.get("voice_search_state")!;
    voiceCb({ source: "chord", state: "routing" });
    voiceCb({ source: "chord", action: "empty" });
    voiceCb({ source: "chord", action: "resume" });
    voiceCb({ source: "chord", action: "next" });
    voiceCb({ source: "chord", action: "previous" });
    voiceCb({ source: "chord", action: "like" });
    voiceCb({ source: "chord", action: "unknown" });

    expect(dispatchNotificationMock).toHaveBeenCalledWith(
      expect.objectContaining({ text: "Added to Liked Songs" }),
    );

    // Cleanup catches throwing handle safely and suppresses further resume/voice events
    cleanup?.();
    const resumeCb = eventListeners.get("deck_resumed")!;
    resumeCb();
    voiceCb({ source: "chord", state: "listening" });
    downCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
    upCb?.(GAMEPAD_BUTTON.REAR_LEFT_UPPER);
    expect(debugSpy).toHaveBeenCalled();

    // Test unregisterHandle with non-handle values
    unregisterHandle(null);
    unregisterHandle({});

    debugSpy.mockRestore();
  });

  it("covers GamepadNavTree input source without ButtonUp and setupChordListener outer catch", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});
    const debugSpy = vi.spyOn(console, "debug").mockImplementation(() => {});

    getWin().GamepadNavTree = {
      m_context: {
        m_controller: {
          m_rgGamepadInputSources: [
            {
              RegisterForGamepadButtonDown: () => null,
            },
          ],
        },
      },
    };
    const cleanup = setupChordListener();
    expect(typeof cleanup).toBe("function");
    cleanup?.();

    // Missing RegisterForGamepadButtonDown early return
    getWin().GamepadNavTree = {
      m_context: {
        m_controller: {
          m_rgGamepadInputSources: [{}],
        },
      },
    };
    const cleanup2 = setupChordListener();
    cleanup2?.();

    // Outer catch when addEventListener throws
    addEventListenerMock.mockImplementationOnce(() => {
      throw new Error("api boom");
    });
    expect(setupChordListener()).toBeNull();
    expect(warnSpy).toHaveBeenCalled();

    warnSpy.mockRestore();
    debugSpy.mockRestore();
  });

  it("covers artwork fetch rejection, audio sink dedup window, and steamosModeListeners", async () => {
    fetchWithQueueAndCacheMock.mockRejectedValueOnce(new Error("img fail"));
    expect(resolveCachedArtworkSync("https://i.scdn.co/fail-sync.jpg")).toBeNull();
    await flushMicrotasks();

    fetchWithQueueAndCacheMock.mockRejectedValueOnce(new Error("img fail"));
    expect(await resolveProxiedArtworkAsync("https://i.scdn.co/fail-async.jpg")).toBeNull();

    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    handleAudioSinkEvent({ type: "disconnected", sink: "bt", message: "  BT lost  " });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(1);
    expect(dispatchNotificationMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ text: "BT lost", tone: "neutral" }),
    );
    // Deduped within 2000ms
    handleAudioSinkEvent({ type: "disconnected", sink: "bt", message: "BT lost" });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(1);
    // Dispatched again after 2000ms
    vi.advanceTimersByTime(2100);
    handleAudioSinkEvent({ type: "disconnected", sink: "bt", message: "BT lost" });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(2);

    // connected without sink_name -> ignored
    handleAudioSinkEvent({ type: "connected" });
    expect(dispatchNotificationMock).toHaveBeenCalledTimes(2);

    // steamosModeListeners notified
    const modeListener = vi.fn();
    steamosModeListeners.add(modeListener);
    handleSteamosModeChanged({ mode: "headless" });
    expect(runtimeState.steamosMode).toBe("headless");
    expect(modeListener).toHaveBeenCalledWith("headless");

    setChordRecordingActive(false);
  });
});
