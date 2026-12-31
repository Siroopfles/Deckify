import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn(() => vi.fn()),
  removeEventListener: vi.fn(),
}));

vi.mock("react", () => ({
  useEffect: vi.fn(),
  useRef: <T,>(initial: T) => ({ current: initial }),
  useCallback: <T extends (...args: never[]) => unknown>(fn: T) => fn,
  useSyncExternalStore: <T,>(
    subscribe: (cb: () => void) => () => void,
    getSnapshot: () => T,
    getServerSnapshot?: () => T,
  ): T => {
    const unsub = subscribe(() => {});
    const val = getSnapshot();
    if (getServerSnapshot) {
      getServerSnapshot();
    }
    unsub();
    return val;
  },
}));

import {
  authStore,
  createExternalStore,
  createStoreHook,
  markAuthenticated,
  markUnauthenticated,
  modalNavStore,
  navigateModalBack,
  navigateModalMode,
  patchSettings,
  playbackStore,
  resetAuthStoreForTest,
  resetModalNavStoreForTest,
  resetPlaybackStoreForTest,
  resetSettingsStoreForTest,
  setAuthState,
  setModalSearchFocused,
  setModalTvLayout,
  setPlaybackDevices,
  setPlaybackStatus,
  setPlaybackVolume,
  setSettingsError,
  setSettingsSaving,
  setSettingsSnapshot,
  settingsStore,
  shallowEqual,
  updatePlaybackState,
  useAuthStore,
  useModalNavStore,
  usePlaybackStore,
  useSettingsStore,
} from "./index";

afterEach(() => {
  resetPlaybackStoreForTest();
  resetSettingsStoreForTest();
  resetAuthStoreForTest();
  resetModalNavStoreForTest();
});

describe("storeFactory", () => {
  it("shallowEqual compares own keys using Object.is", () => {
    const obj = { a: 1, b: Number.NaN };
    expect(shallowEqual(obj, obj)).toBe(true);
    expect(shallowEqual({ a: 1, b: Number.NaN }, { a: 1, b: Number.NaN })).toBe(true);
    expect(shallowEqual({ a: 1 }, { a: 1, b: 2 } as { a: number })).toBe(false);
    expect(shallowEqual({ a: 1, b: 2 }, { a: 1, c: 2 } as unknown as { a: number; b: number })).toBe(false);
    expect(shallowEqual({ a: 1 }, { a: 2 })).toBe(false);
  });

  it("bails out when setState, replaceState, or reset produce shallowly equal state", () => {
    const store = createExternalStore({ count: 0, label: "init" });
    const listener = vi.fn();
    const unsub = store.subscribe(listener);
    const snap0 = store.getSnapshot();

    store.setState({ count: 0 });
    store.replaceState({ count: 0, label: "init" });
    store.reset();
    expect(listener).not.toHaveBeenCalled();
    expect(store.getSnapshot()).toBe(snap0);

    store.setState((prev) => ({ count: prev.count + 1 }));
    expect(listener).toHaveBeenCalledTimes(1);
    expect(store.getSnapshot().count).toBe(1);

    store.replaceState({ count: 5, label: "next" });
    expect(listener).toHaveBeenCalledTimes(2);
    expect(store.getSnapshot()).toEqual({ count: 5, label: "next" });

    store.reset();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(store.getSnapshot()).toEqual({ count: 0, label: "init" });

    unsub();
    store.setState({ count: 9 });
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it("createStoreHook supports full snapshot and selector via useSyncExternalStore", () => {
    const store = createExternalStore({ count: 1, tag: "a" });
    const useStore = createStoreHook(store);

    expect(useStore()).toEqual({ count: 1, tag: "a" });
    expect(useStore((s) => s.count)).toBe(1);

    store.setState({ count: 42 });
    expect(useStore().count).toBe(42);
    expect(useStore((s) => s.count)).toBe(42);
  });
});

describe("playbackStore", () => {
  it("updates playback state, volume clamping, devices, and status", () => {
    const listener = vi.fn();
    const unsub = playbackStore.subscribe(listener);

    updatePlaybackState({ shuffle: true, repeatMode: "context", isLiked: true });
    expect(playbackStore.getSnapshot().shuffle).toBe(true);
    expect(playbackStore.getSnapshot().repeatMode).toBe("context");
    expect(playbackStore.getSnapshot().isLiked).toBe(true);

    setPlaybackVolume(150);
    expect(playbackStore.getSnapshot().volumePercent).toBe(100);
    setPlaybackVolume(-10);
    expect(playbackStore.getSnapshot().volumePercent).toBe(0);
    setPlaybackVolume(63.6);
    expect(playbackStore.getSnapshot().volumePercent).toBe(64);

    setPlaybackDevices([{ id: "d1", name: "Deck", is_active: true } as never], "d1");
    expect(playbackStore.getSnapshot().activeDeviceId).toBe("d1");
    expect(playbackStore.getSnapshot().devices).toHaveLength(1);
    setPlaybackDevices([{ id: "d2", name: "TV", is_active: false } as never]);
    expect(playbackStore.getSnapshot().activeDeviceId).toBe("d1");

    setPlaybackStatus({ state: "playing", position_ms: 12345 } as never, 999);
    expect(playbackStore.getSnapshot().isPlaying).toBe(true);
    expect(playbackStore.getSnapshot().progressMs).toBe(12345);
    expect(playbackStore.getSnapshot().lastSyncedAt).toBe(999);

    setPlaybackStatus({ state: "paused" } as never, 1000);
    expect(playbackStore.getSnapshot().isPlaying).toBe(false);
    expect(playbackStore.getSnapshot().progressMs).toBe(12345);

    setPlaybackStatus(null, 1001);
    expect(playbackStore.getSnapshot().status).toBeNull();
    expect(playbackStore.getSnapshot().isPlaying).toBe(false);

    expect(usePlaybackStore((s) => s.volumePercent)).toBe(64);

    unsub();
    expect(listener.mock.calls.length).toBeGreaterThanOrEqual(5);
  });
});

describe("settingsStore", () => {
  it("manages snapshot, patch, saving, and error transitions", () => {
    expect(useSettingsStore().loaded).toBe(false);

    setSettingsSnapshot({ audio_quality: "320" } as never);
    expect(useSettingsStore().loaded).toBe(true);
    expect(useSettingsStore().settings?.audio_quality).toBe("320");

    patchSettings({ normalize_volume: true } as never);
    expect(useSettingsStore().settings).toEqual({ audio_quality: "320", normalize_volume: true });

    setSettingsSaving(true);
    expect(settingsStore.getSnapshot().saving).toBe(true);

    setSettingsError("disk full");
    expect(useSettingsStore().error).toBe("disk full");
    expect(useSettingsStore().saving).toBe(false);

    setSettingsSnapshot(null);
    expect(useSettingsStore().loaded).toBe(false);

    patchSettings({ audio_quality: "160" } as never);
    expect(useSettingsStore().settings).toEqual({ audio_quality: "160" });
  });
});

describe("authStore", () => {
  it("tracks authentication lifecycle", () => {
    expect(useAuthStore().status).toBe("unknown");

    setAuthState({ status: "authorizing" });
    expect(authStore.getSnapshot().status).toBe("authorizing");

    markAuthenticated("user-1", "DJ Deck", true);
    expect(useAuthStore()).toEqual({
      status: "authenticated",
      accountId: "user-1",
      displayName: "DJ Deck",
      hasSpotifyCredentials: true,
      isPremium: true,
      error: null,
    });

    markAuthenticated("user-2");
    expect(useAuthStore().displayName).toBeNull();
    expect(useAuthStore().isPremium).toBeNull();

    markUnauthenticated("expired");
    expect(useAuthStore().status).toBe("error");
    expect(useAuthStore().error).toBe("expired");

    markUnauthenticated();
    expect(useAuthStore().status).toBe("unauthenticated");
    expect(useAuthStore().error).toBeNull();
  });
});

describe("modalNavStore", () => {
  it("navigates modes with bounded history and tracks layout/focus flags", () => {
    expect(useModalNavStore().activeMode).toBe("now_playing");
    expect(navigateModalBack()).toBe("now_playing");

    navigateModalMode("now_playing");
    expect(useModalNavStore().history).toEqual([]);

    navigateModalMode("lyrics");
    navigateModalMode("playlists");
    navigateModalMode("queue");
    expect(useModalNavStore().activeMode).toBe("queue");
    expect(useModalNavStore().previousMode).toBe("playlists");
    expect(useModalNavStore().history).toEqual(["now_playing", "lyrics", "playlists"]);

    expect(navigateModalBack()).toBe("playlists");
    expect(useModalNavStore().activeMode).toBe("playlists");
    expect(useModalNavStore().previousMode).toBe("lyrics");

    navigateModalBack();
    navigateModalBack();
    expect(useModalNavStore().activeMode).toBe("now_playing");
    expect(useModalNavStore().previousMode).toBeNull();
    expect(useModalNavStore().history).toEqual([]);

    setModalTvLayout(true);
    setModalSearchFocused(true);
    expect(modalNavStore.getSnapshot().isTvLayout).toBe(true);
    expect(modalNavStore.getSnapshot().isSearchFocused).toBe(true);
  });
});
