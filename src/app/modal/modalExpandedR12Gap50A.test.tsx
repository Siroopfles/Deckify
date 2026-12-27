import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import type {
  AlbumItem,
  PinnedPlaylistItem,
  PlaylistItem,
  StatusResponse,
  TrackItem,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.hoisted(() => vi.fn());
vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const mockRpc = vi.hoisted(() => ({
  toggleLike: vi.fn(),
  controlPlayback: vi.fn(),
  setVolume: vi.fn(),
  getDevices: vi.fn(),
  transferPlayback: vi.fn(),
  playTracks: vi.fn(),
  getPlaylistTracks: vi.fn(),
  getAlbumTracks: vi.fn(),
  setPlaybackSpeed: vi.fn(),
  playAiDj: vi.fn(),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: new Proxy(
    {},
    {
      get: (_target, prop: string | symbol) => {
        if (typeof prop === "symbol" || prop === "then") return undefined;
        if (prop in mockRpc) {
          return (...args: unknown[]) =>
            (mockRpc as Record<string, (...a: unknown[]) => unknown>)[prop](...args);
        }
        return vi.fn().mockResolvedValue({ ok: true });
      },
    },
  ),
}));

import {
  executeToggleLikeRequest,
  resolveTvModeActive,
  shouldAutoShowOnboarding,
  useModalOpenCollectionHandlers,
  useModalPlaybackCore,
} from "./DeckifyExpandedModal";
import type { usePlaybackStatus } from "../../shared/hooks/usePlaybackStatus";

function makeClock() {
  return {
    currentPosMs: 0,
    durationMs: 180000,
    isPlaying: false,
    isScrubbing: false,
    scrubTo: vi.fn(),
    scrubDelta: vi.fn(),
    reset: vi.fn(),
  } as unknown as ReturnType<typeof usePlaybackStatus>["clock"];
}

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("DeckifyExpandedModal helpers and hooks (R12 A)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    for (const fn of Object.values(mockRpc)) {
      fn.mockResolvedValue({ ok: true });
    }
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("covers resolveTvModeActive and shouldAutoShowOnboarding branches", () => {
    expect(resolveTvModeActive("tv", false, false, 800)).toBe(true);
    expect(resolveTvModeActive("handheld", true, true, 3840)).toBe(false);
    expect(resolveTvModeActive(undefined, false, false, 1920)).toBe(true);
    expect(resolveTvModeActive(undefined, false, false, 1280)).toBe(false);
    expect(resolveTvModeActive(null, true, false, Number.NaN)).toBe(true);
    expect(resolveTvModeActive(null, false, true, undefined)).toBe(true);
    expect(resolveTvModeActive(null, false, false, Number.POSITIVE_INFINITY)).toBe(false);

    expect(shouldAutoShowOnboarding(null)).toBe(false);
    expect(shouldAutoShowOnboarding(undefined)).toBe(false);
    expect(
      shouldAutoShowOnboarding({
        authenticated: false,
        settings: { onboarding_completed: true },
      } as unknown as StatusResponse),
    ).toBe(false);
    expect(
      shouldAutoShowOnboarding({
        authenticated: true,
        settings: { onboarding_completed: false },
      } as unknown as StatusResponse),
    ).toBe(false);
    expect(
      shouldAutoShowOnboarding({
        authenticated: false,
        settings: { onboarding_completed: false },
      } as unknown as StatusResponse),
    ).toBe(true);
  });

  it("covers executeToggleLikeRequest success, stale, error, and reject paths", async () => {
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const rollback = vi.fn();
    const likeSeqRef = { current: 1 };

    mockRpc.toggleLike.mockResolvedValueOnce({ ok: true, is_liked: true });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(showToast).toHaveBeenCalledWith("Added to Liked Songs");
    expect(refreshStatus).toHaveBeenCalledTimes(1);

    mockRpc.toggleLike.mockResolvedValueOnce({ ok: true, is_liked: false });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(showToast).toHaveBeenCalledWith("Removed from Liked Songs");
    expect(refreshStatus).toHaveBeenCalledTimes(2);

    // stale seq ignored
    mockRpc.toggleLike.mockResolvedValueOnce({ ok: true, is_liked: true });
    await executeToggleLikeRequest({ tid: "t1", seq: 0, likeSeqRef, showToast, refreshStatus, rollback });
    expect(refreshStatus).toHaveBeenCalledTimes(2);

    mockRpc.toggleLike.mockResolvedValueOnce({ ok: false, error: "Rate limited" });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(rollback).toHaveBeenCalledWith("Rate limited");

    mockRpc.toggleLike.mockResolvedValueOnce({ ok: false });
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(rollback).toHaveBeenCalledWith("Failed to update Liked Songs");

    mockRpc.toggleLike.mockRejectedValueOnce(new Error("net"));
    await executeToggleLikeRequest({ tid: "t1", seq: 1, likeSeqRef, showToast, refreshStatus, rollback });
    expect(rollback).toHaveBeenCalledTimes(3);
  });

  it("covers useModalPlaybackCore play/pause, coalesced skip/volume, switch-to-deck, seek, and tv control", async () => {
    vi.useFakeTimers();
    const status = {
      is_playing: true,
      volume: 60,
      settings: { device_name: "Deckify" },
    } as unknown as StatusResponse;
    const setStatus = vi.fn((updater: React.SetStateAction<StatusResponse | null>) => {
      if (typeof updater === "function") updater(status);
    });
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const clock = makeClock();

    const { result, unmount } = renderHook(() =>
      useModalPlaybackCore({ status, setStatus, refreshStatus, showToast, clock }),
    );

    // pause ok, error with msg, error without msg, thrown Error & string
    mockRpc.controlPlayback
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "Paused fail" })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("boom"))
      .mockRejectedValueOnce("raw-err");

    await act(async () => {
      await result.current.handlePlayPause();
      await result.current.handlePlayPause();
      await result.current.handlePlayPause();
      await result.current.handlePlayPause();
      await result.current.handlePlayPause();
    });
    expect(mockRpc.controlPlayback).toHaveBeenCalledWith("pause", "");
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("Paused fail") }));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("Request failed") }));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("boom") }));
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("raw-err") }));

    // tv control + coalesced next/prev
    mockRpc.controlPlayback.mockClear();
    mockRpc.controlPlayback.mockResolvedValueOnce({ ok: false, error: "skip fail" });
    await act(async () => {
      result.current.handleTvControl("next");
      vi.advanceTimersByTime(160);
      await Promise.resolve();
    });
    expect(mockRpc.controlPlayback).toHaveBeenCalledWith("next", "");
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("skip fail") }));

    mockRpc.controlPlayback.mockRejectedValueOnce(new Error("prev err"));
    await act(async () => {
      result.current.handleTvControl("previous");
      vi.advanceTimersByTime(160);
      await Promise.resolve();
    });
    expect(mockRpc.controlPlayback).toHaveBeenCalledWith("previous", "");

    mockRpc.controlPlayback.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      result.current.handleTvControl("next");
      vi.advanceTimersByTime(160);
      await Promise.resolve();
    });
    expect(mockRpc.controlPlayback).toHaveBeenCalledWith("next", "");

    await act(async () => {
      result.current.handleTvControl("play_pause");
    });
    expect(mockRpc.controlPlayback).toHaveBeenCalledWith("pause", "");

    // playTrack success, fail with error, fail without error
    mockRpc.playTracks
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: "no active device" })
      .mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.handlePlayTrack("spotify:track:1");
      await result.current.handlePlayTrack("spotify:track:2");
      await result.current.handlePlayTrack("spotify:track:3");
    });
    expect(showToast).toHaveBeenCalledWith("Playback started");
    expect(showToast).toHaveBeenCalledWith("no active device");
    expect(showToast).toHaveBeenCalledWith("Playback failed");

    // seek delta & seek playback (finite + non-finite)
    act(() => {
      result.current.handleSeekDelta(Number.NaN);
      result.current.handleSeekDelta(10);
      result.current.handleSeekPlayback(Number.POSITIVE_INFINITY);
      result.current.handleSeekPlayback(-500);
      result.current.handleSeekPlayback(42000);
    });
    expect(clock.scrubDelta).toHaveBeenCalledTimes(1);
    expect(clock.scrubDelta).toHaveBeenCalledWith(10000);
    expect(clock.scrubTo).toHaveBeenCalledTimes(2);
    expect(clock.scrubTo).toHaveBeenNthCalledWith(1, 0);
    expect(clock.scrubTo).toHaveBeenNthCalledWith(2, 42000);

    // volume delta (non-finite ignored, clamped, coalesced ok/fail/throw)
    mockRpc.setVolume
      .mockResolvedValueOnce({ ok: false, error: "vol err" })
      .mockRejectedValueOnce(new Error("vol throw"));
    await act(async () => {
      result.current.handleVolumeDelta(Number.NaN);
      result.current.handleVolumeDelta(50);
      vi.advanceTimersByTime(230);
      await Promise.resolve();
    });
    expect(showToast).toHaveBeenCalledWith("Volume: 100%");
    expect(mockRpc.setVolume).toHaveBeenCalledWith(100);

    await act(async () => {
      result.current.handleVolumeDelta(-100);
      vi.advanceTimersByTime(230);
      await Promise.resolve();
    });
    expect(showToast).toHaveBeenCalledWith("Volume: 0%");

    // handleSwitchToDeck: unavailable, transfer fail, transfer ok, thrown, guard
    mockRpc.getDevices.mockResolvedValueOnce({ ok: false, devices: [] });
    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(mockToast).toHaveBeenCalledWith(
      expect.objectContaining({ body: expect.stringContaining("Local Deck device is not available") }),
    );

    mockRpc.getDevices.mockResolvedValueOnce({
      ok: true,
      local_device_name: "Deck",
      devices: [{ id: "dev1", name: "Deck" }],
    });
    mockRpc.transferPlayback.mockResolvedValueOnce({ ok: false, error: "busy" });
    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("busy") }));

    mockRpc.getDevices.mockResolvedValueOnce({
      ok: true,
      devices: [{ id: "dev1", name: "Deckify" }],
    });
    mockRpc.transferPlayback.mockResolvedValueOnce({ ok: true });
    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(mockRpc.transferPlayback).toHaveBeenCalledWith("dev1");

    mockRpc.getDevices.mockRejectedValueOnce(new Error("dev net"));
    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({ body: expect.stringContaining("dev net") }));

    // cleanup cancels pending timers cleanly
    act(() => {
      result.current.handleNext();
      result.current.handleVolumeDelta(5);
    });
    unmount();
    vi.advanceTimersByTime(500);
  });

  it("covers useModalPlaybackCore default volume when status is null or volume is missing", () => {
    const setStatus = vi.fn((updater: React.SetStateAction<StatusResponse | null>) => {
      if (typeof updater === "function") expect(updater(null)).toBeNull();
    });
    const showToast = vi.fn();
    const { result } = renderHook(() =>
      useModalPlaybackCore({
        status: null,
        setStatus,
        refreshStatus: vi.fn(),
        showToast,
        clock: makeClock(),
      }),
    );

    act(() => {
      result.current.handleVolumeDelta(10);
    });
    expect(showToast).toHaveBeenCalledWith("Volume: 60%");
    expect(setStatus).toHaveBeenCalled();
  });

  it("covers useModalOpenCollectionHandlers playlist, album, speed, and AI DJ branches", async () => {
    const pushNavHistory = vi.fn();
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const focusedCollectionRef = { current: { uri: "u", name: "n", type: "playlist" } as PinnedPlaylistItem | null };
    const setActivePlaylist = vi.fn((u: React.SetStateAction<PlaylistItem | null>) => {
      if (typeof u === "function") {
        u({ id: "pl1", name: "Old", uri: "spotify:playlist:pl1", description: "OldDesc", is_mixed: false } as PlaylistItem);
        u(null);
      }
    });
    const setPlaylistTracks = vi.fn();
    const setActiveAlbum = vi.fn();
    const setAlbumTracks = vi.fn();
    const setMode = vi.fn();
    const setLoadingContent = vi.fn();

    const { result, rerender } = renderHook(
      ({ backend }: { backend: string | undefined }) =>
        useModalOpenCollectionHandlers({
          pushNavHistory,
          showToast,
          refreshStatus,
          statusAudioBackend: backend,
          focusedCollectionRef,
          setActivePlaylist,
          setPlaylistTracks,
          setActiveAlbum,
          setAlbumTracks,
          setMode,
          setLoadingContent,
        }),
      { initialProps: { backend: "librespot" as string | undefined } },
    );

    // playlist success
    mockRpc.getPlaylistTracks.mockResolvedValueOnce({
      ok: true,
      tracks: [{ id: "t1", uri: "spotify:track:t1", name: "T1" }],
      playlist_name: "NewName",
      playlist_description: "NewDesc",
      is_mixed: true,
    });
    await act(async () => {
      await result.current.handleOpenPlaylist({ id: "pl1", name: "Old", uri: "spotify:playlist:pl1" } as PlaylistItem);
    });
    expect(focusedCollectionRef.current).toBeNull();
    expect(setPlaylistTracks).toHaveBeenCalled();

    // playlist failure with & without error + reject
    mockRpc.getPlaylistTracks
      .mockResolvedValueOnce({ ok: false, error: "pl err" })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("pl throw"));
    await act(async () => {
      await result.current.handleOpenPlaylist({ id: "pl2", name: "P2", uri: "spotify:playlist:pl2" } as PlaylistItem);
      await result.current.handleOpenPlaylist({ id: "pl3", name: "P3", uri: "spotify:playlist:pl3" } as PlaylistItem);
      await result.current.handleOpenPlaylist({ id: "pl4", name: "P4", uri: "spotify:playlist:pl4" } as PlaylistItem);
    });
    expect(showToast).toHaveBeenCalledWith("pl err");
    expect(showToast).toHaveBeenCalledWith("Failed to load playlist tracks");

    // stale playlist response ignored
    const plDef = deferred<{ ok: boolean; tracks?: TrackItem[] }>();
    mockRpc.getPlaylistTracks
      .mockReturnValueOnce(plDef.promise)
      .mockResolvedValueOnce({ ok: true, tracks: [] });
    let firstPl!: Promise<void>;
    await act(async () => {
      firstPl = result.current.handleOpenPlaylist({ id: "pl-old", name: "Old", uri: "u1" } as PlaylistItem);
      await result.current.handleOpenPlaylist({ id: "pl-new", name: "New", uri: "u2" } as PlaylistItem);
      plDef.resolve({ ok: false });
      await firstPl;
    });

    // album success, ok:false, reject, stale
    mockRpc.getAlbumTracks
      .mockResolvedValueOnce({ ok: true, tracks: [{ id: "a1", uri: "spotify:track:a1", name: "A1" }] })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("alb err"));
    await act(async () => {
      await result.current.handleOpenAlbum({ id: "al1", name: "Alb1", uri: "spotify:album:al1" } as AlbumItem);
      await result.current.handleOpenAlbum({ id: "al2", name: "Alb2", uri: "spotify:album:al2" } as AlbumItem);
      await result.current.handleOpenAlbum({ id: "al3", name: "Alb3", uri: "spotify:album:al3" } as AlbumItem);
    });
    expect(setAlbumTracks).toHaveBeenCalledWith([{ id: "a1", uri: "spotify:track:a1", name: "A1" }]);

    // playback speed branches
    mockRpc.setPlaybackSpeed
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, unsupported_backend: true })
      .mockResolvedValueOnce({ ok: false, error: "bad speed" })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("speed throw"));
    await act(async () => {
      await result.current.handleSetPlaybackSpeed(1.5);
      await result.current.handleSetPlaybackSpeed(2);
      await result.current.handleSetPlaybackSpeed(0.5);
      await result.current.handleSetPlaybackSpeed(1);
      await result.current.handleSetPlaybackSpeed(1.25);
    });
    expect(refreshStatus).toHaveBeenCalledTimes(1);
    expect(showToast).toHaveBeenCalledWith("Playback speed requires the Official Spotify Client engine.");
    expect(showToast).toHaveBeenCalledWith("bad speed");

    // AI DJ requires spotify_client backend
    await act(async () => {
      await result.current.handlePlayAiDj();
    });
    expect(showToast).toHaveBeenCalledWith("Requires Official Spotify Client");

    rerender({ backend: "spotify_client" });
    mockRpc.playAiDj
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, requires_spotify_client: true })
      .mockResolvedValueOnce({ ok: false, error: "dj err" })
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("dj throw"));
    await act(async () => {
      await result.current.handlePlayAiDj();
      await result.current.handlePlayAiDj();
      await result.current.handlePlayAiDj();
      await result.current.handlePlayAiDj();
      await result.current.handlePlayAiDj();
    });
    expect(showToast).toHaveBeenCalledWith("Starting AI DJ");
    expect(showToast).toHaveBeenCalledWith("dj err");
    expect(showToast).toHaveBeenCalledWith("Failed to start AI DJ");
  });

});
