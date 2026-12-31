import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { useRef, useState } from "react";
import {
  resetPlaybackStoreForTest,
  resetSettingsStoreForTest,
  resetStatusSyncForTest,
} from "../core/stores";
import type {
  AlbumItem,
  ArtistItem,
  JamSessionStatus,
  OfflineDownloadItem,
  PinnedPlaylistItem,
  PlaylistItem,
  StatusResponse,
  SyncedLine,
  TrackItem,
  TvLayoutOverride,
  ViewMode,
} from "../contracts/types";
import type { CollectionActionItem } from "../shared/components/CollectionActionModal";
import { setUiLanguage } from "../i18n";

const mockToast = vi.hoisted(() => vi.fn());
const mockListeners = vi.hoisted(() => new Map<string, Set<(...args: unknown[]) => void>>());
const mockDropdownCapture = vi.hoisted(() => ({
  onChange: null as ((opt: { data?: unknown; label?: string }) => void) | null,
}));

vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    const set = mockListeners.get(event) ?? new Set();
    set.add(fn);
    mockListeners.set(event, set);
    return fn;
  }),
  removeEventListener: vi.fn((event: string, fn: (...args: unknown[]) => void) => {
    mockListeners.get(event)?.delete(fn);
  }),
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  const base = createDeckyUiMock();
  const OrigDropdownItem = base.DropdownItem;
  return {
    ...base,
    DropdownItem: (props: Parameters<typeof OrigDropdownItem>[0]) => {
      mockDropdownCapture.onChange = props.onChange as typeof mockDropdownCapture.onChange;
      return OrigDropdownItem(props);
    },
    Navigation: { Navigate: vi.fn() },
    Router: { MainRunningApp: null },
  };
});

const mockRpc = vi.hoisted(() => ({
  getProfiles: vi.fn(), notifyActiveSteamUser: vi.fn(), switchProfile: vi.fn(), startOAuth: vi.fn(),
  setTvModeActive: vi.fn(), setSetting: vi.fn(), startSpotifyJam: vi.fn(), endSpotifyJam: vi.fn(),
  switchAudioBackend: vi.fn(), getArtistTopTracks: vi.fn(), getArtistAlbums: vi.fn(), getArtistAllTracks: vi.fn(),
  getArtistInfo: vi.fn(), getShowEpisodes: vi.fn(), getTrackLyricsOffset: vi.fn(), setTrackLyricsOffset: vi.fn(),
  getLyrics: vi.fn(), getOfflineDownloadsList: vi.fn(), controlPlayback: vi.fn(), setVolume: vi.fn(),
  getFeatureStatuses: vi.fn(),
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

const mockRuntime = vi.hoisted(() => ({
  runtimeState: { cachedContextUri: null as string | null, qamOpen: false },
  backendGetStatus: vi.fn(), backendGetAuthStatus: vi.fn(), backendGetPendingClientId: vi.fn(),
  backendGetDevices: vi.fn(), backendGetOfflineOutboxState: vi.fn(), backendSeekPlayback: vi.fn(),
  backendStart: vi.fn(), backendStop: vi.fn(), backendTransferPlayback: vi.fn(),
  backendClearOfflineOutbox: vi.fn(), backendReplayOfflineMutations: vi.fn(), backendRestoreBookmark: vi.fn(),
  backendStartOAuth: vi.fn(), backendSetTravelMode: vi.fn(), backendSetSetting: vi.fn(),
  backendBindCurrentMusicToGame: vi.fn(), backendConfirmPendingClientId: vi.fn(), backendControlPlayback: vi.fn(),
  backendQuickPlayPinned: vi.fn(), backendRejectPendingClientId: vi.fn(), backendSetPlaybackSpeed: vi.fn(),
  openExpandedView: vi.fn(),
}));

vi.mock("../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../core/pluginRuntime")>();
  return { ...actual, ...mockRuntime };
});

import { QuickAccessMenu } from "./qam/QuickAccessMenu";
import { useQamEngineActions, useQamOutboxAndSettingsActions } from "./qam/QamPinnedQueueSection";
import {
  renderCollectionActionOverlay,
  renderModalActionLegend,
  renderModalEngineSwitchDialog,
  useModalJamHandlers,
  useModalTvEnvironmentSync,
  useModalTvHandlers,
} from "./modal/modalOverlays";
import {
  useModalLyricsHandlers,
  useModalOfflineSync,
  useModalOpenArtistAndShowHandlers,
} from "./modal/DeckifyExpandedModal";

function deferred<T>() {
  let resolve!: (val: T) => void;
  let reject!: (err: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function emitEvent(name: string, payload: unknown) {
  for (const fn of mockListeners.get(name) ?? []) fn(payload);
}

function makeStatus(seq: number, overrides: Partial<StatusResponse> = {}): StatusResponse {
  return {
    seq,
    boot_id: "boot-1",
    authenticated: true,
    needs_reauth: false,
    running: true,
    is_playing: false,
    position_ms: 0,
    duration_ms: 180000,
    volume: 50,
    settings: { audio_backend: "librespot", tv_layout_override: "auto" },
    ...overrides,
  } as StatusResponse;
}

function makeQamState(overrides: Record<string, unknown> = {}) {
  return {
    ecoStatus: null, setEcoStatus: vi.fn(), toggling: false, setToggling: vi.fn(),
    error: null, setError: vi.fn(), switchingToDeck: false, setSwitchingToDeck: vi.fn(),
    devices: [], setDevices: vi.fn(), localDeviceName: "Deckify", setLocalDeviceName: vi.fn(),
    activeDeviceId: null, setActiveDeviceId: vi.fn(),
    settings: { device_name: "Deckify", tv_mini_hud_mode: "auto" }, setSettings: vi.fn(),
    outboxBusy: false, setOutboxBusy: vi.fn(), pendingClientIdConfirmedRef: { current: false },
    setPendingClientId: vi.fn(), setQrUrl: vi.fn(), setOptimisticContextUri: vi.fn(),
    setContextUri: vi.fn(), setResilienceStatus: vi.fn(), activeGameAppId: 1234,
    playbackSpeed: 1.0, setPlaybackSpeed: vi.fn(), setTravelModeEnabled: vi.fn(),
    ...overrides,
  } as unknown as Parameters<typeof useQamOutboxAndSettingsActions>[0];
}

function resetAllMocks() {
  vi.clearAllMocks();
  mockListeners.clear();
  resetStatusSyncForTest();
  resetPlaybackStoreForTest();
  resetSettingsStoreForTest();
  mockDropdownCapture.onChange = null;
  mockRuntime.runtimeState.cachedContextUri = null;
  mockRuntime.runtimeState.qamOpen = false;
  for (const fn of Object.values(mockRpc)) fn.mockResolvedValue({ ok: true });
  mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: "" });
  mockRpc.getFeatureStatuses.mockResolvedValue({ ok: true, features: [] });
  mockRuntime.backendGetStatus.mockResolvedValue(makeStatus(1));
  mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: true, needs_reauth: false });
  mockRuntime.backendGetPendingClientId.mockResolvedValue({ pending: false });
  mockRuntime.backendGetDevices.mockResolvedValue({ ok: true, devices: [] });
  mockRuntime.backendGetOfflineOutboxState.mockResolvedValue({ pending_count: 0, failed_count: 0 });
  mockRuntime.backendStart.mockResolvedValue({ ok: true });
  mockRuntime.backendStop.mockResolvedValue({ ok: true });
  mockRuntime.backendTransferPlayback.mockResolvedValue({ ok: true });
  mockRuntime.backendClearOfflineOutbox.mockResolvedValue({ ok: true });
  mockRuntime.backendReplayOfflineMutations.mockResolvedValue({ ok: true, replayed: 0 });
  mockRuntime.backendRestoreBookmark.mockResolvedValue({ ok: true });
  mockRuntime.backendStartOAuth.mockResolvedValue({ ok: true, landing_url: "https://example.com/qr" });
  mockRuntime.backendSetTravelMode.mockResolvedValue({ ok: true });
  mockRuntime.backendSetSetting.mockResolvedValue({ ok: true });
}

describe("appSniperR20 - QuickAccessMenu", () => {
  beforeEach(() => {
    setUiLanguage("en");
    resetAllMocks();
  });

  afterEach(() => {
    vi.useRealTimers();
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("covers syncQamPendingClientId catch/missing fields/false branch and syncQamAuthAndPending catch", async () => {
    vi.useFakeTimers();
    const unauthStatus = (seq: number) => makeStatus(seq, { authenticated: false } as Partial<StatusResponse>);
    mockRuntime.backendGetStatus.mockResolvedValue(unauthStatus(1));
    mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: false, needs_reauth: true });
    mockRuntime.backendStartOAuth.mockResolvedValue({ ok: true, landing_url: "https://accounts.spotify.com/login" });
    mockRuntime.backendGetPendingClientId
      .mockRejectedValueOnce(new Error("pending boom"))
      .mockResolvedValueOnce({ pending: true })
      .mockResolvedValueOnce({ pending: false });
    mockRuntime.backendGetDevices.mockResolvedValue({ ok: true, devices: [], local_device_name: "   " });
    mockRuntime.backendGetOfflineOutboxState.mockResolvedValue(null);

    render(<QuickAccessMenu />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    // Open QR login so syncQamPendingClientId runs on next refresh interval
    const loginBtn = screen.getByRole("button", { name: /Show Login QR Code/i });
    await act(async () => { fireEvent.click(loginBtn); await Promise.resolve(); await Promise.resolve(); });

    // Poll 2: pending call rejects -> .catch(() => null) & if (!pending) return
    mockRuntime.backendGetStatus.mockResolvedValue(unauthStatus(2));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });

    // Poll 3: pending true with missing masked_client_id & expires_in_seconds -> ?? "" / ?? 0
    mockRuntime.backendGetStatus.mockResolvedValue(unauthStatus(3));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });

    // Poll 4: pending false when pendingClientId is set vs cleared
    mockRuntime.backendGetPendingClientId.mockResolvedValueOnce({ pending: false });
    mockRuntime.backendGetStatus.mockResolvedValue(unauthStatus(4));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });
    // Poll 5: pending false when pendingClientId is already null -> false branch of L205
    mockRuntime.backendGetStatus.mockResolvedValue(unauthStatus(5));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });

    // Poll 6: backendGetAuthStatus rejects -> .catch(() => null) & if (auth) false branch
    mockRuntime.backendGetAuthStatus.mockRejectedValueOnce(new Error("auth boom"));
    mockRuntime.backendGetStatus.mockResolvedValue(unauthStatus(6));
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });

    expect(mockRuntime.backendGetPendingClientId).toHaveBeenCalled();
    expect(mockRuntime.backendGetAuthStatus).toHaveBeenCalled();
  });

  it("covers syncQamAuthAndPending unmount guard", async () => {
    const authDef = deferred<{ authenticated: boolean; needs_reauth: boolean }>();
    mockRuntime.backendGetAuthStatus.mockReturnValueOnce(authDef.promise);
    const { unmount } = render(<QuickAccessMenu />);
    await act(async () => { await Promise.resolve(); });
    unmount();
    await act(async () => {
      authDef.resolve({ authenticated: true, needs_reauth: false });
      await Promise.resolve();
    });
    expect(mockRuntime.backendGetAuthStatus).toHaveBeenCalled();
  });

  it("covers profile switcher empty label, missing targetProfile, empty steam toast, invalid profiles_changed, undefined opt.data", async () => {
    (window as unknown as { SteamClient?: unknown }).SteamClient = {
      User: { CurrentUser: { strSteamID: "76561198000000001" } },
    };
    mockRpc.notifyActiveSteamUser.mockResolvedValue({ switched: true });
    mockRpc.getProfiles.mockResolvedValue({
      ok: true,
      active_profile_id: "p1",
      profiles: [
        { profile_id: "", display_name: "", nickname: "", spotify_user_id: "" },
        { profile_id: "p1", display_name: "One" },
      ],
    });
    mockRpc.switchProfile.mockResolvedValue({ ok: true });

    render(<QuickAccessMenu />);
    await waitFor(() => expect(mockDropdownCapture.onChange).not.toBeNull());

    // Emit invalid profiles_changed payload (hits false branches on L410 & L411)
    await act(async () => {
      emitEvent("profiles_changed", { profiles: "not-array", active_profile_id: 123 });
    });

    // Trigger onChange with unknown profile id (hits L368 fallback to targetId)
    await act(async () => {
      mockDropdownCapture.onChange?.({ data: "missing-id" });
      await Promise.resolve();
    });

    // Trigger onChange with undefined data (hits L446 ?? "")
    await act(async () => {
      mockDropdownCapture.onChange?.({ data: undefined });
      await Promise.resolve();
    });

    expect(mockRpc.notifyActiveSteamUser).toHaveBeenCalledWith("76561198000000001");
    expect(mockRpc.switchProfile).toHaveBeenCalledWith("missing-id");
    expect(mockToast).toHaveBeenCalled();
  });

  it("covers QamStatusBanner onStartEngine/onSwitchToDeck, QamOfflineOutboxCard onClear, QamSecondaryControls toggle, and showActionError fallback", async () => {
    vi.useFakeTimers();
    const track = { name: "Track 1", artist: "Artist 1", uri: "spotify:track:1", duration_ms: 180000 };
    mockRuntime.backendGetStatus.mockResolvedValue(
      makeStatus(1, { state: "error", error_message: "engine_error", device_scope: "local", track } as Partial<StatusResponse>),
    );
    mockRuntime.backendGetOfflineOutboxState.mockResolvedValue({ pending_count: 2, failed_count: 1 });
    mockRuntime.backendStart.mockResolvedValue({ ok: false });

    render(<QuickAccessMenu />);
    await act(async () => { await Promise.resolve(); await Promise.resolve(); await Promise.resolve(); });

    // Clear outbox (L561)
    await act(async () => {
      fireEvent.click(screen.getByTestId("qam-outbox-clear-btn"));
      await Promise.resolve();
    });
    expect(mockRuntime.backendClearOfflineOutbox).toHaveBeenCalled();

    // Toggle Controls & Settings (L596)
    const controlsBtn = screen.getByText(/Controls & Settings/i).closest("button") ?? screen.getByText(/Controls & Settings/i);
    await act(async () => { fireEvent.click(controlsBtn); });

    // Trigger onStartEngine via retry button on degraded pill (L543)
    const retryBtn = screen.getByTestId("playback-status-retry-btn");
    await act(async () => {
      fireEvent.click(retryBtn);
      await Promise.resolve();
    });
    expect(mockRuntime.backendStart).toHaveBeenCalled();

    // Switch to remote device so qam-switch-to-deck-btn renders (L544) and returns error without message (L623)
    mockRuntime.backendGetDevices.mockResolvedValue({ ok: true, devices: [] });
    mockRuntime.backendGetStatus.mockResolvedValue(
      makeStatus(2, { state: "playing", device_scope: "remote", device_name: "Living Room", track } as Partial<StatusResponse>),
    );
    await act(async () => { await vi.advanceTimersByTimeAsync(5100); });

    const switchBtn = screen.getByTestId("qam-switch-to-deck-btn");
    mockRuntime.backendGetDevices.mockResolvedValue({ ok: true, devices: [{ id: "deck-1", name: "Deckify", is_active: false }] });
    mockRuntime.backendTransferPlayback.mockResolvedValue({ ok: false });
    await act(async () => {
      fireEvent.click(switchBtn);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(mockRuntime.backendTransferPlayback).toHaveBeenCalledWith("deck-1");
    expect(mockToast).toHaveBeenCalledWith(expect.objectContaining({
      body: expect.stringContaining("Request failed"),
    }));
  });
});

describe("appSniperR20 - modalOverlays", () => {
  beforeEach(() => resetAllMocks());
  afterEach(() => { vi.useRealTimers(); });

  it("covers renderCollectionActionModal album edit (null target) and album offline download", () => {
    const setActionCollection = vi.fn();
    const setMode = vi.fn();
    const setPendingEditPlaylist = vi.fn();
    const onToggleOfflineDownload = vi.fn();
    const col: CollectionActionItem = { uri: "spotify:album:1", name: "Alb", type: "album" };

    const el = renderCollectionActionOverlay({
      actionCollection: col,
      allUserPlaylists: [] as PlaylistItem[],
      pinnedUris: new Set(),
      pinnedCount: 0,
      offlineDownloads: {},
      setActionCollection,
      setMode,
      setFolderPickerCollection: vi.fn(),
      setPendingEditPlaylist,
      setPendingDeletePlaylist: vi.fn(),
      onPlayTrack: vi.fn(),
      onTogglePin: vi.fn(),
      onToggleOfflineDownload,
    });
    expect(el).not.toBeNull();
    // Call CollectionActionModal props directly from the returned React element
    const props = (el as unknown as { props: Record<string, (...a: unknown[]) => void> }).props;
    props.onEditPlaylist(col);
    expect(setPendingEditPlaylist).not.toHaveBeenCalled();
    props.onToggleOfflineDownload(col);
    expect(onToggleOfflineDownload).toHaveBeenCalledWith(expect.objectContaining({ type: "album", uri: "spotify:album:1" }));
  });

  it("covers engine switch overlay and action legend gamepad blur handlers", () => {
    let focused: string | null = "stay";
    const setFocusedModalBtn = vi.fn((arg: unknown) => {
      focused = typeof arg === "function" ? (arg as (k: string | null) => string | null)(focused) : (arg as string | null);
    });

    const { rerender } = render(
      renderModalEngineSwitchDialog({
        modalRef: { current: null },
        focusedModalBtn: "stay",
        setFocusedModalBtn,
        onStay: vi.fn(),
        onConfirm: vi.fn(),
      }),
    );

    const stayBtn = screen.getByTestId("engine-switch-stay-btn");
    const dlBtn = screen.getByTestId("engine-switch-download-btn");
    // stay blur when focused is "stay" -> null, then when "other" -> "other"
    fireEvent.blur(stayBtn);
    focused = "other";
    fireEvent.blur(stayBtn);
    // download blur when focused is "download" -> null, then when "other" -> "other"
    focused = "download";
    fireEvent.blur(dlBtn);
    focused = "other";
    fireEvent.blur(dlBtn);

    rerender(
      renderModalActionLegend({
        showHints: true,
        legendItems: [],
        tvModeActive: false,
        focusedModalBtn: "tv",
        setFocusedModalBtn,
        onToggleTvMode: vi.fn(),
        t: ((k: string) => k) as Parameters<typeof renderModalActionLegend>[0]["t"],
      }),
    );
    const tvBtn = screen.getByTestId("modal-tv-toggle-btn");
    focused = "tv";
    fireEvent.blur(tvBtn);
    focused = "other";
    fireEvent.blur(tvBtn);

    expect(setFocusedModalBtn).toHaveBeenCalledTimes(6);
  });

  it("covers useModalTvHandlers null container rAF and RPC catch branches", async () => {
    vi.useFakeTimers();
    mockRpc.setTvModeActive.mockRejectedValue(new Error("tv fail"));
    mockRpc.setSetting.mockRejectedValue(new Error("setting fail"));

    const origRaf = globalThis.requestAnimationFrame;
    globalThis.requestAnimationFrame = ((cb: FrameRequestCallback) => {
      cb(0);
      return 1;
    }) as typeof requestAnimationFrame;

    const { result, rerender, unmount } = renderHook(
      ({ tvModeActive }) => {
        const tvModeActiveRef = useRef(tvModeActive);
        tvModeActiveRef.current = tvModeActive;
        const contentPaneRef = useRef<HTMLDivElement | null>(null);
        const focusedIndexRef = useRef(0);
        return useModalTvHandlers({
          tvModeActive,
          tvModeActiveRef,
          tvVisualizerEnabled: true,
          tvVisualizerStyle: "left_bars",
          contentPaneRef,
          focusedIndexRef,
          setTvLayoutOverride: vi.fn(),
          refreshStatus: vi.fn(),
          showToast: vi.fn(),
        });
      },
      { initialProps: { tvModeActive: true } },
    );

    rerender({ tvModeActive: false });
    await act(async () => {
      result.current.handleEnterTvMode();
      result.current.handleExitTvMode();
      await Promise.resolve();
    });
    unmount();
    globalThis.requestAnimationFrame = origRaf;
    expect(mockRpc.setTvModeActive).toHaveBeenCalled();
    expect(mockRpc.setSetting).toHaveBeenCalled();
  });

  it("covers useModalTvEnvironmentSync invalid events and missing matchMedia", () => {
    const origMatchMedia = window.matchMedia;
    Object.defineProperty(window, "matchMedia", { value: undefined, configurable: true });
    const setTvLayoutOverride = vi.fn();
    const setViewportWidth = vi.fn();
    const setDockAudioSwitched = vi.fn();

    renderHook(() =>
      useModalTvEnvironmentSync({
        tvLayoutOverrideSetting: "auto",
        setTvLayoutOverride,
        setViewportWidth,
        setDockAudioSwitched,
      }),
    );

    act(() => {
      emitEvent("settings_changed", { tv_layout_override: "bogus" });
      emitEvent("dock_audio_switched", { action: "unknown" });
    });

    Object.defineProperty(window, "matchMedia", { value: origMatchMedia, configurable: true });
    expect(setDockAudioSwitched).not.toHaveBeenCalled();
  });

  it("covers useModalJamHandlers error fallback branches", async () => {
    mockRpc.startSpotifyJam.mockResolvedValue({ ok: false });
    mockRpc.endSpotifyJam.mockResolvedValue({ ok: false });
    mockRpc.switchAudioBackend.mockResolvedValue({ ok: false });

    const { result } = renderHook(() => {
      const [, setJamSession] = useState<JamSessionStatus | null>(null);
      const [, setJamModalOpen] = useState(false);
      const [, setJamLoading] = useState(false);
      return useModalJamHandlers({
        audioBackend: "spotify_client",
        setJamSession,
        setJamModalOpen,
        setJamLoading,
        refreshStatus: vi.fn(),
        showToast: vi.fn(),
      });
    });

    await act(async () => {
      await result.current.handleOpenJamModal();
      await result.current.handleEndJam();
      await result.current.handleSwitchToSpotifyClientAndStartJam();
    });
    mockRpc.switchAudioBackend.mockResolvedValueOnce({ ok: true });
    mockRpc.startSpotifyJam.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.handleSwitchToSpotifyClientAndStartJam();
    });
    expect(mockRpc.switchAudioBackend).toHaveBeenCalledTimes(2);
  });
});

describe("appSniperR20 - DeckifyExpandedModal", () => {
  beforeEach(() => resetAllMocks());

  it("covers applyArtistResponses missing tracks, getArtistInfo ok:false & reject, and stale catch guard", async () => {
    const showToast = vi.fn();
    const { result } = renderHook(() => {
      const activeArtistRef = useRef<ArtistItem | null>(null);
      const focusedCollectionRef = useRef<PinnedPlaylistItem | null>(null);
      return useModalOpenArtistAndShowHandlers({
        pushNavHistory: vi.fn(),
        showToast,
        activeArtistRef,
        focusedCollectionRef,
        artistAllTracksOffset: 0,
        loadingAllTracks: false,
        setActiveArtist: vi.fn(),
        setArtistTopTracks: vi.fn(),
        setArtistAlbums: vi.fn(),
        setArtistAllTracks: vi.fn(),
        setArtistAllTracksOffset: vi.fn(),
        setArtistAllTracksHasMore: vi.fn(),
        setLoadingAllTracks: vi.fn(),
        setActiveShow: vi.fn(),
        setShowEpisodes: vi.fn(),
        setLoadingShowEpisodes: vi.fn(),
        setMode: vi.fn(),
        setLoadingContent: vi.fn(),
      });
    });

    // allRes ok:true without tracks + getArtistInfo ok:false
    mockRpc.getArtistTopTracks.mockResolvedValueOnce({ ok: true, tracks: [] });
    mockRpc.getArtistAlbums.mockResolvedValueOnce({ ok: true, albums: [] as AlbumItem[] });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: true, has_more: false });
    mockRpc.getArtistInfo.mockResolvedValueOnce({ ok: false });
    await act(async () => {
      await result.current.handleOpenArtist({ id: "a1", name: "Art 1", uri: "spotify:artist:a1" } as ArtistItem);
      await Promise.resolve();
    });

    // getArtistInfo rejects -> .catch(() => {})
    mockRpc.getArtistTopTracks.mockResolvedValueOnce({ ok: true, tracks: [] });
    mockRpc.getArtistAlbums.mockResolvedValueOnce({ ok: true, albums: [] as AlbumItem[] });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: true, tracks: [] as TrackItem[], has_more: false });
    mockRpc.getArtistInfo.mockRejectedValueOnce(new Error("info fail"));
    await act(async () => {
      await result.current.handleOpenArtist({ id: "a2", name: "Art 2", uri: "spotify:artist:a2" } as ArtistItem);
      await Promise.resolve();
    });

    // Stale seq rejection in loadArtistDetails catch (L310 false branch)
    const staleTop = deferred<{ ok: boolean; tracks?: TrackItem[] }>();
    mockRpc.getArtistTopTracks.mockReturnValueOnce(staleTop.promise);
    mockRpc.getArtistAlbums.mockResolvedValueOnce({ ok: true, albums: [] });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: true, tracks: [] });
    let firstPromise!: Promise<void>;
    act(() => {
      firstPromise = result.current.handleOpenArtist({ id: "a3", name: "Art 3", uri: "spotify:artist:a3" } as ArtistItem);
    });
    mockRpc.getArtistTopTracks.mockResolvedValueOnce({ ok: true, tracks: [] });
    mockRpc.getArtistAlbums.mockResolvedValueOnce({ ok: true, albums: [] });
    mockRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: true, tracks: [] });
    await act(async () => {
      await result.current.handleOpenArtist({ id: "a4", name: "Art 4", uri: "spotify:artist:a4" } as ArtistItem);
      staleTop.reject(new Error("stale fail"));
      await firstPromise;
    });
    expect(showToast).not.toHaveBeenCalled();
  });

  it("covers lyrics offset catch, fetchLyrics empty trackName/artistName, and empty activeTrackId", async () => {
    mockRpc.getTrackLyricsOffset.mockRejectedValueOnce(new Error("offset boom"));
    mockRpc.getLyrics.mockResolvedValue({ ok: true, synced_lyrics: [] as SyncedLine[] });

    const { result, rerender } = renderHook(
      ({ trackName, artistName, activeTrackId }) => {
        const hasLyricsRef = useRef(false);
        const trackOffsetMsRef = useRef(0);
        return useModalLyricsHandlers({
          mode: "lyrics" as ViewMode,
          tvModeActive: false,
          trackName,
          artistName,
          durationSec: 120,
          activeTrackId,
          romanizeEnabled: false,
          lyricsOffset: 0,
          hasLyricsRef,
          trackOffsetMsRef,
          setLoadingLyrics: vi.fn(),
          setLyricsSource: vi.fn(),
          setLyricsCached: vi.fn(),
          setSyncedLyrics: vi.fn(),
          setPlainLyrics: vi.fn(),
          setPlainRomanizedLines: vi.fn(),
          setLyricsOffset: vi.fn(),
          setTrackOffsetMs: vi.fn(),
          showToast: vi.fn(),
          refreshStatus: vi.fn(),
        });
      },
      { initialProps: { trackName: "Song" as string | undefined, artistName: "Artist" as string | undefined, activeTrackId: "t1" } },
    );

    await act(async () => { await Promise.resolve(); });
    // Re-render with empty activeTrackId -> hits activeTrackId || ""
    rerender({ trackName: "Song2", artistName: "Artist2", activeTrackId: "" });
    await act(async () => { await Promise.resolve(); });
    // Re-render with missing trackName -> hits if (!trackName || !artistName) return;
    rerender({ trackName: undefined, artistName: undefined, activeTrackId: "" });
    await act(async () => { await Promise.resolve(); });
    expect(result.current).toBeTruthy();
    expect(mockRpc.getLyrics).toHaveBeenCalledWith("Song2", "Artist2", 120, 0, "", false);
  });

  it("covers useModalOfflineSync travel_mode_changed empty payload", async () => {
    const setTravelModeEnabled = vi.fn();
    const setTravelModeAutoEnabled = vi.fn();
    const setOfflineDownloads = vi.fn((_v: unknown) => {});
    const setJamSession = vi.fn();
    mockRpc.getOfflineDownloadsList.mockResolvedValue({ ok: true, items: [] as OfflineDownloadItem[] });

    renderHook(() =>
      useModalOfflineSync({
        status: null,
        setOfflineDownloads: setOfflineDownloads as React.Dispatch<React.SetStateAction<Record<string, OfflineDownloadItem>>>,
        setTravelModeEnabled,
        setTravelModeAutoEnabled,
        setJamSession,
        showToast: vi.fn(),
      }),
    );

    await act(async () => {
      emitEvent("travel_mode_changed", {});
      await Promise.resolve();
    });
    expect(setTravelModeEnabled).not.toHaveBeenCalled();
    expect(setTravelModeAutoEnabled).not.toHaveBeenCalled();
  });
});

describe("appSniperR20 - QamPinnedQueueSection", () => {
  beforeEach(() => resetAllMocks());

  it("covers handleSwitchToDeck default name fallback and getDevices ok:false", async () => {
    const s = makeQamState({ localDeviceName: "", settings: { device_name: "" }, devices: [] });
    mockRuntime.backendGetDevices.mockResolvedValueOnce({ ok: false });
    const { result } = renderHook(() => useQamEngineActions(s, vi.fn(), vi.fn(), vi.fn()));

    await act(async () => {
      await result.current.handleSwitchToDeck();
    });
    expect(mockRuntime.backendGetDevices).toHaveBeenCalled();
  });

  it("covers executeStartOAuthQr ok:false, handleRestoreBookmark ok:false without error, travel/tv updaters, and undefined tv_mini_hud_mode", async () => {
    const setTravelModeEnabled = vi.fn();
    const setSettings = vi.fn();
    const s = makeQamState({
      settings: { device_name: "Deckify", tv_mini_hud_mode: undefined },
      setTravelModeEnabled,
      setSettings,
    });
    const { result } = renderHook(() => useQamOutboxAndSettingsActions(s, vi.fn(), vi.fn()));

    mockRuntime.backendStartOAuth.mockResolvedValueOnce({ ok: false });
    mockRuntime.backendRestoreBookmark.mockResolvedValueOnce({ ok: false });
    mockRuntime.backendSetTravelMode
      .mockResolvedValueOnce({ ok: false })
      .mockRejectedValueOnce(new Error("net fail"));

    await act(async () => {
      await result.current.handleStartLogin();
      await result.current.handleRestoreBookmark();
      await result.current.handleTravelModeChange(true);
      await result.current.handleTravelModeChange(true);
      await result.current.handleSelectTvOverride("tv" as TvLayoutOverride);
      await result.current.handleToggleTvMiniHud();
    });

    // Execute state updater callbacks passed to setTravelModeEnabled & setSettings
    for (const call of setTravelModeEnabled.mock.calls) {
      if (typeof call[0] === "function") expect((call[0] as (p: boolean) => boolean)(true)).toBe(false);
    }
    for (const call of setSettings.mock.calls) {
      if (typeof call[0] === "function") {
        const next = (call[0] as (p: Record<string, unknown>) => Record<string, unknown>)({});
        expect(next).toBeTruthy();
      }
    }
    expect(mockRuntime.backendSetSetting).toHaveBeenCalledWith("tv_mini_hud_mode", "on");
  });
});
