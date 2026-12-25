import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setUiLanguage } from "../../i18n";
import type {
  AlbumItem,
  ArtistItem,
  PinnedPlaylistItem,
  PlaylistItem,
  QueueItem,
  StatusResponse,
  TrackItem,
  ViewMode,
} from "../../contracts/types";

const apiListeners = new Map<string, Array<(...args: unknown[]) => void>>();
const mockToasterToast = vi.fn();

vi.mock("@decky/api", () => ({
  callable: () => vi.fn().mockResolvedValue({ ok: true }),
  addEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = apiListeners.get(event) ?? [];
    list.push(cb);
    apiListeners.set(event, list);
    return cb;
  }),
  removeEventListener: vi.fn((event: string, cb: (...args: unknown[]) => void) => {
    const list = apiListeners.get(event) ?? [];
    apiListeners.set(event, list.filter((x) => x !== cb));
  }),
  toaster: { toast: (...args: unknown[]) => mockToasterToast(...args) },
}));

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("../../core/themeBus", () => ({
  useAccentTheme: () => ({ accent: "#1DB954", animationsSuspended: false }),
  getThemeCssVars: () => ({}),
  registerThemeDocument: () => vi.fn(),
}));

const mockStatusRef: { current: StatusResponse | null } = {
  current: {
    authenticated: true,
    is_playing: true,
    volume: 50,
    position_ms: 1000,
    duration_ms: 180000,
    audio_backend: "librespot",
    track_meta: {
      id: "t1",
      track_id: "t1",
      uri: "spotify:track:t1",
      name: "Song One",
      artist: "Artist One",
      duration_ms: 180000,
    },
    settings: {
      onboarding_completed: true,
      device_name: "Deckify",
      show_controller_hints: true,
      trigger_nav_enabled: true,
      pinned_playlists: [{ uri: "spotify:playlist:p1", name: "P1", type: "playlist" }],
    },
  } as unknown as StatusResponse,
};

vi.mock("../../shared/hooks/usePlaybackStatus", () => ({
  usePlaybackStatus: () => ({
    status: mockStatusRef.current,
    setStatus: vi.fn((fn: unknown) => {
      if (typeof fn === "function") mockStatusRef.current = (fn as (p: StatusResponse | null) => StatusResponse | null)(mockStatusRef.current);
      else mockStatusRef.current = fn as StatusResponse | null;
    }),
    refreshStatus: vi.fn(),
    currentPositionMs: 1000,
    fsmState: "playing",
    reason: null,
    clock: { scrubTo: vi.fn(), scrubDelta: vi.fn() },
  }),
}));

vi.mock("../../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({
    featureStatuses: [
      { id: "stats", enabled: true, active: true },
      { id: "soundtrack", enabled: true, active: true },
    ],
    setFeatureStatuses: vi.fn(),
  }),
}));

vi.mock("../../shared/components/Sidebar", () => ({
  Sidebar: ({ onSelectMode, onFocusTrack, onOpenActions }: {
    onSelectMode: (m: ViewMode) => void;
    onFocusTrack: (t: TrackItem | null, idx?: number) => void;
    onOpenActions: (t: TrackItem | null) => void;
  }) => (
    <div data-testid="mock-sidebar">
      <button data-testid="nav-lyrics" onClick={() => onSelectMode("lyrics")}>lyrics</button>
      <button data-testid="nav-discovery" onClick={() => onSelectMode("discovery")}>discovery</button>
      <button data-testid="nav-playlists" onClick={() => onSelectMode("playlists")}>playlists</button>
      <button data-testid="nav-liked" onClick={() => onSelectMode("liked")}>liked</button>
      <button data-testid="nav-albums" onClick={() => onSelectMode("albums")}>albums</button>
      <button data-testid="nav-artists" onClick={() => onSelectMode("artists")}>artists</button>
      <button data-testid="nav-recent" onClick={() => onSelectMode("recent")}>recent</button>
      <button data-testid="nav-episodes" onClick={() => onSelectMode("episodes")}>episodes</button>
      <button data-testid="nav-local" onClick={() => onSelectMode("local")}>local</button>
      <button data-testid="nav-stats" onClick={() => onSelectMode("stats")}>stats</button>
      <button data-testid="nav-search" onClick={() => onSelectMode("search")}>search</button>
      <button data-testid="nav-queue" onClick={() => onSelectMode("queue")}>queue</button>
      <button data-testid="nav-devices" onClick={() => onSelectMode("devices")}>devices</button>
      <button data-testid="nav-soundtracks" onClick={() => onSelectMode("soundtracks")}>soundtracks</button>
      <button data-testid="nav-engine" onClick={() => onSelectMode("engine")}>engine</button>
      <button data-testid="focus-track" onClick={() => onFocusTrack({ id: "ft1", uri: "spotify:track:ft1", name: "FT" }, 2)}>ft</button>
      <button data-testid="open-action-track" onClick={() => onOpenActions({ id: "at1", uri: "spotify:track:at1", name: "AT" })}>at</button>
    </div>
  ),
}));

vi.mock("../../features/playback/NowPlayingTab", () => ({ NowPlayingTab: () => <div data-testid="tab-now-playing" /> }));
vi.mock("../../features/playback/LyricsTab", () => ({ LyricsTab: () => <div data-testid="tab-lyrics" /> }));
vi.mock("../../features/library/DiscoveryTab", () => ({ DiscoveryTab: () => <div data-testid="tab-discovery" /> }));
vi.mock("../../features/library/PlaylistsTab", () => ({ PlaylistsTab: () => <div data-testid="tab-playlists" /> }));
vi.mock("../../features/library/LikedSongsTab", () => ({ LikedSongsTab: () => <div data-testid="tab-liked" /> }));
vi.mock("../../features/library/AlbumsTab", () => ({ AlbumsTab: () => <div data-testid="tab-albums" /> }));
vi.mock("../../features/library/ArtistsTab", () => ({ ArtistsTab: () => <div data-testid="tab-artists" /> }));
vi.mock("../../features/library/RecentTab", () => ({ RecentTab: () => <div data-testid="tab-recent" /> }));
vi.mock("../../features/library/PodcastsTab", () => ({ PodcastsTab: () => <div data-testid="tab-episodes" /> }));
vi.mock("../../features/local/LocalMusicTab", () => ({ LocalMusicTab: () => <div data-testid="tab-local" /> }));
vi.mock("../../features/stats/StatsTab", () => ({ StatsTab: () => <div data-testid="tab-stats" /> }));
vi.mock("../../features/library/SearchTab", () => ({ SearchTab: () => <div data-testid="tab-search" /> }));
vi.mock("../../features/playback/QueueTab", () => ({ QueueTab: () => <div data-testid="tab-queue" /> }));
vi.mock("../../features/playback/DevicesTab", () => ({ DevicesTab: () => <div data-testid="tab-devices" /> }));
vi.mock("../../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: () => <div data-testid="tab-soundtracks" /> }));
vi.mock("../../features/settings/SettingsTab", () => ({
  SettingsTab: ({ onLaunchOnboarding }: { onLaunchOnboarding?: () => void }) => (
    <div data-testid="tab-engine">
      <button data-testid="launch-onboarding" onClick={onLaunchOnboarding}>onboard</button>
    </div>
  ),
}));
vi.mock("../tv/TvSplitView", () => ({ TvSplitView: () => <div data-testid="mock-tv-split" /> }));
vi.mock("../../features/onboarding/OnboardingWizardModal", () => ({
  OnboardingWizardModal: ({ onClose }: { onClose: () => void }) => (
    <div data-testid="mock-onboarding"><button onClick={onClose}>close-ob</button></div>
  ),
}));

vi.mock("../../core/rpcClient", () => ({
  rpcClient: {
    controlPlayback: vi.fn().mockResolvedValue({ ok: true }),
    setVolume: vi.fn().mockResolvedValue({ ok: true }),
    getDevices: vi.fn().mockResolvedValue({ ok: true, devices: [], local_device_name: "Deckify" }),
    transferPlayback: vi.fn().mockResolvedValue({ ok: true }),
    playTracks: vi.fn().mockResolvedValue({ ok: true }),
    getPlaylistFolders: vi.fn().mockResolvedValue({ ok: true, folders: [] }),
    getPlaylists: vi.fn().mockResolvedValue({ ok: true, playlists: [] }),
    getPlaylistTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
    getLikedTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [], total: 0 }),
    getSavedAlbums: vi.fn().mockResolvedValue({ ok: true, albums: [] }),
    getAlbumTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
    getFollowedArtists: vi.fn().mockResolvedValue({ ok: true, artists: [] }),
    getRecentlyPlayed: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
    getSavedEpisodes: vi.fn().mockResolvedValue({ ok: true, episodes: [] }),
    getSavedShows: vi.fn().mockResolvedValue({ ok: true, shows: [] }),
    getQueue: vi.fn().mockResolvedValue({ ok: true, queue: [] }),
    setPlaybackSpeed: vi.fn().mockResolvedValue({ ok: true }),
    playAiDj: vi.fn().mockResolvedValue({ ok: true }),
    getArtistTopTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [] }),
    getArtistAlbums: vi.fn().mockResolvedValue({ ok: true, albums: [] }),
    getArtistAllTracks: vi.fn().mockResolvedValue({ ok: true, tracks: [], has_more: false, next_album_offset: 3 }),
    getArtistInfo: vi.fn().mockResolvedValue({ ok: true, artist: { id: "ar1", image_url: "img" } }),
    getShowEpisodes: vi.fn().mockResolvedValue({ ok: true, episodes: [] }),
    getTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: true, offset_ms: 0 }),
    setTrackLyricsOffset: vi.fn().mockResolvedValue({ ok: true }),
    getLyrics: vi.fn().mockResolvedValue({ ok: true, synced_lyrics: "[00:01.00]Hi" }),
    setSetting: vi.fn().mockResolvedValue({ ok: true }),
    setTvModeActive: vi.fn().mockResolvedValue({ ok: true }),
    startSpotifyJam: vi.fn().mockResolvedValue({ ok: true, active: true }),
    endSpotifyJam: vi.fn().mockResolvedValue({ ok: true }),
    switchAudioBackend: vi.fn().mockResolvedValue({ ok: true }),
    getOfflineDownloadsList: vi.fn().mockResolvedValue({ ok: true, items: [] }),
    setTravelMode: vi.fn().mockResolvedValue({ ok: true, travel_mode_enabled: false, travel_mode_auto_enabled: true }),
    toggleOfflineDownload: vi.fn().mockResolvedValue({ ok: true }),
    toggleLike: vi.fn().mockResolvedValue({ ok: true, is_liked: true }),
    getJamStatus: vi.fn().mockResolvedValue({ ok: true, active: true }),
    startRadio: vi.fn().mockResolvedValue({ ok: true }),
    addToQueue: vi.fn().mockResolvedValue({ ok: true }),
    addTrackToPlaylist: vi.fn().mockResolvedValue({ ok: true }),
    removeTrackFromPlaylist: vi.fn().mockResolvedValue({ ok: true }),
    managePlaylistFolder: vi.fn().mockResolvedValue({ ok: true }),
    createPlaylist: vi.fn().mockResolvedValue({ ok: true, playlist: { id: "newp", name: "New", uri: "spotify:playlist:newp" } }),
    updatePlaylistDetails: vi.fn().mockResolvedValue({ ok: true }),
    deletePlaylist: vi.fn().mockResolvedValue({ ok: true }),
    reorderPlaylistTracks: vi.fn().mockResolvedValue({ ok: true }),
    reorderQueueTrack: vi.fn().mockResolvedValue({ ok: true }),
    removeQueueTrack: vi.fn().mockResolvedValue({ ok: true }),
    clearQueue: vi.fn().mockResolvedValue({ ok: true }),
    setRepeat: vi.fn().mockResolvedValue({ ok: true }),
    setShuffle: vi.fn().mockResolvedValue({ ok: true }),
    setNativeMix: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

import { rpcClient } from "../../core/rpcClient";
import {
  DeckifyExpandedModal,
  useModalAttachNav,
  useModalLyricsHandlers,
  useModalOfflineAndTravelHandlers,
  useModalOfflineSync,
  useModalOpenArtistAndShowHandlers,
  useModalOpenCollectionHandlers,
  useModalPlaybackCore,
} from "./DeckifyExpandedModal";
import {
  findCollectionPlaylistTarget,
  formatLowDiskMsg,
  runPlayTrackRequest,
  useModalActionsRuntime,
  useModalDataRuntime,
} from "./modalDrilldowns";
import {
  handleGamepadAction,
  handleModalCancelEvent,
  handleTriggerListJump,
  handleTriggerSeek,
  useModalTabLoadEffects,
  type GamepadActionCtx,
  type ModalCancelCtx,
  type StoppableEvent,
  type TriggerListJumpCtx,
  type TriggerSeekCtx,
} from "./modalChordHandlers";
import {
  renderModalEngineSwitchDialog,
  renderModalPillsOverlay,
  useModalJamHandlers,
  useModalTvHandlers,
} from "./modalOverlays";
import { useModalCoreState } from "./modalTabRenderer";

const mockedRpc = vi.mocked(rpcClient);

function emitEvent(name: string, payload: unknown) {
  for (const cb of apiListeners.get(name) ?? []) {
    cb(payload);
  }
}

async function flush() {
  for (let i = 0; i < 4; i++) await Promise.resolve();
}

describe("modalR3Gap50", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    setUiLanguage("en");
    apiListeners.clear();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders DeckifyExpandedModal across all tabs and TV toggle", async () => {
    const closeModal = vi.fn();
    render(<DeckifyExpandedModal closeModal={closeModal} />);
    expect(screen.getByTestId("tab-now-playing")).toBeTruthy();

    const tabs = [
      "lyrics", "discovery", "playlists", "liked", "albums", "artists",
      "recent", "episodes", "local", "stats", "search", "queue",
      "devices", "soundtracks", "engine",
    ];
    for (const tab of tabs) {
      fireEvent.click(screen.getByTestId(`nav-${tab}`));
      expect(screen.getByTestId(`tab-${tab}`)).toBeTruthy();
    }

    fireEvent.click(screen.getByTestId("launch-onboarding"));
    expect(screen.getByTestId("mock-onboarding")).toBeTruthy();
    fireEvent.click(screen.getByText("close-ob"));

    fireEvent.click(screen.getByTestId("focus-track"));
    fireEvent.click(screen.getByTestId("open-action-track"));

    fireEvent.click(screen.getByTestId("modal-tv-toggle-btn"));
    expect(screen.getByTestId("mock-tv-split")).toBeTruthy();
    fireEvent.click(screen.getByTestId("modal-tv-toggle-btn"));
    await flush();
  });

  it("DeckifyExpandedModal hooks cover error/reject/guard branches", async () => {
    vi.useFakeTimers();
    const setStatus = vi.fn();
    const refreshStatus = vi.fn();
    const showToast = vi.fn();
    const clock = { scrubTo: vi.fn(), scrubDelta: vi.fn() };
    const status = { is_playing: false, volume: Number.NaN, settings: { device_name: "Deck" } } as unknown as StatusResponse;

    const { result: pb } = renderHook(() =>
      useModalPlaybackCore({ status, setStatus, refreshStatus, showToast, clock: clock as never }),
    );
    mockedRpc.controlPlayback.mockRejectedValueOnce(new Error("boom"));
    await act(async () => { await pb.current.handlePlayPause(); });
    expect(mockToasterToast).toHaveBeenCalled();

    mockedRpc.getDevices.mockResolvedValueOnce({ ok: true, devices: [] });
    await act(async () => { await pb.current.handleSwitchToDeck(); });
    mockedRpc.getDevices.mockResolvedValueOnce({ ok: true, devices: [{ id: "d1", name: "Deck", is_active: false, type: "Computer", volume_percent: 40 }] });
    mockedRpc.transferPlayback.mockResolvedValueOnce({ ok: false, error: "xfer" });
    await act(async () => { await pb.current.handleSwitchToDeck(); });
    mockedRpc.getDevices.mockRejectedValueOnce(new Error("net"));
    await act(async () => { await pb.current.handleSwitchToDeck(); });

    mockedRpc.playTracks.mockResolvedValueOnce({ ok: false, error: "pf" });
    await act(async () => { await pb.current.handlePlayTrack("spotify:track:1"); });
    act(() => {
      pb.current.handleSeekDelta(Number.NaN);
      pb.current.handleSeekDelta(5);
      pb.current.handleSeekPlayback(Number.NaN);
      pb.current.handleSeekPlayback(-100);
      pb.current.handleVolumeDelta(Number.NaN);
      pb.current.handleVolumeDelta(80);
      vi.advanceTimersByTime(250);
    });
    mockedRpc.controlPlayback.mockResolvedValueOnce({ ok: false, error: "nxt" });
    act(() => { pb.current.handleNext(); vi.advanceTimersByTime(200); });
    mockedRpc.setVolume.mockRejectedValueOnce(new Error("vol"));
    act(() => { pb.current.handleVolumeDelta(-10); vi.advanceTimersByTime(250); });
  });

  it("collection, artist, show, and lyrics handler error branches", async () => {
    const pushNavHistory = vi.fn();
    const showToast = vi.fn();
    const refreshStatus = vi.fn();
    const focusedCollectionRef = { current: null as PinnedPlaylistItem | null };
    const setActivePlaylist = vi.fn();
    const setPlaylistTracks = vi.fn();
    const setActiveAlbum = vi.fn();
    const setAlbumTracks = vi.fn();
    const setMode = vi.fn();
    const setLoadingContent = vi.fn();

    const { result: col } = renderHook(() =>
      useModalOpenCollectionHandlers({
        pushNavHistory, showToast, refreshStatus, statusAudioBackend: "librespot",
        focusedCollectionRef, setActivePlaylist, setPlaylistTracks, setActiveAlbum,
        setAlbumTracks, setMode, setLoadingContent,
      }),
    );

    mockedRpc.getPlaylistTracks.mockResolvedValueOnce({ ok: false, error: "nope" });
    await act(async () => { await col.current.handleOpenPlaylist({ id: "p1", name: "P1", uri: "spotify:playlist:p1" }); });
    mockedRpc.getPlaylistTracks.mockRejectedValueOnce(new Error("err"));
    await act(async () => { await col.current.handleOpenPlaylist({ id: "p2", name: "P2", uri: "spotify:playlist:p2" }); });
    mockedRpc.getAlbumTracks.mockRejectedValueOnce(new Error("err"));
    await act(async () => { await col.current.handleOpenAlbum({ id: "a1", name: "A1", artist: "Art", uri: "spotify:album:a1" }); });

    mockedRpc.setPlaybackSpeed.mockResolvedValueOnce({ ok: false, unsupported_backend: true });
    await act(async () => { await col.current.handleSetPlaybackSpeed(1.5); });
    mockedRpc.setPlaybackSpeed.mockResolvedValueOnce({ ok: false, error: "spd" });
    await act(async () => { await col.current.handleSetPlaybackSpeed(1.5); });
    mockedRpc.setPlaybackSpeed.mockRejectedValueOnce(new Error("spd"));
    await act(async () => { await col.current.handleSetPlaybackSpeed(1.5); });
    await act(async () => { await col.current.handlePlayAiDj(); });

    const { result: colSc } = renderHook(() =>
      useModalOpenCollectionHandlers({
        pushNavHistory, showToast, refreshStatus, statusAudioBackend: "spotify_client",
        focusedCollectionRef, setActivePlaylist, setPlaylistTracks, setActiveAlbum,
        setAlbumTracks, setMode, setLoadingContent,
      }),
    );
    mockedRpc.playAiDj.mockResolvedValueOnce({ ok: false, requires_spotify_client: true });
    await act(async () => { await colSc.current.handlePlayAiDj(); });
    mockedRpc.playAiDj.mockResolvedValueOnce({ ok: false, error: "dj" });
    await act(async () => { await colSc.current.handlePlayAiDj(); });
    mockedRpc.playAiDj.mockRejectedValueOnce(new Error("dj"));
    await act(async () => { await colSc.current.handlePlayAiDj(); });

    const activeArtistRef = { current: { id: "ar1", name: "Art" } as ArtistItem | null };
    const { result: art } = renderHook(() =>
      useModalOpenArtistAndShowHandlers({
        pushNavHistory, showToast, activeArtistRef, focusedCollectionRef,
        artistAllTracksOffset: 0, loadingAllTracks: false,
        setActiveArtist: vi.fn(), setArtistTopTracks: vi.fn(), setArtistAlbums: vi.fn(),
        setArtistAllTracks: vi.fn(), setArtistAllTracksOffset: vi.fn(),
        setArtistAllTracksHasMore: vi.fn(), setLoadingAllTracks: vi.fn(),
        setActiveShow: vi.fn(), setShowEpisodes: vi.fn(), setLoadingShowEpisodes: vi.fn(),
        setMode, setLoadingContent,
      }),
    );
    mockedRpc.getArtistTopTracks.mockResolvedValueOnce({ ok: false });
    mockedRpc.getArtistAlbums.mockResolvedValueOnce({ ok: false });
    mockedRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: false });
    await act(async () => { await art.current.handleOpenArtist({ id: "ar1", name: "Art" }); });
    mockedRpc.getArtistAllTracks.mockResolvedValueOnce({ ok: false });
    await act(async () => { await art.current.handleLoadMoreArtistTracks(); });
    mockedRpc.getArtistAllTracks.mockRejectedValueOnce(new Error("more"));
    await act(async () => { await art.current.handleLoadMoreArtistTracks(); });
    mockedRpc.getShowEpisodes.mockResolvedValueOnce({ ok: false, error: "sh" });
    await act(async () => { await art.current.handleOpenShow({ id: "s1", name: "Show", uri: "spotify:show:s1" }); });
    mockedRpc.getShowEpisodes.mockRejectedValueOnce(new Error("sh"));
    await act(async () => { await art.current.handleOpenShow({ id: "s1", name: "Show", uri: "spotify:show:s1" }); });

    const trackOffsetMsRef = { current: 0 };
    const { result: lyr } = renderHook(() =>
      useModalLyricsHandlers({
        mode: "lyrics", tvModeActive: false, trackName: "S", artistName: "A", durationSec: 100,
        activeTrackId: "t1", romanizeEnabled: false, lyricsOffset: 0,
        hasLyricsRef: { current: true }, trackOffsetMsRef,
        setLoadingLyrics: vi.fn(), setLyricsSource: vi.fn(), setLyricsCached: vi.fn(),
        setSyncedLyrics: vi.fn(), setPlainLyrics: vi.fn(), setPlainRomanizedLines: vi.fn(),
        setLyricsOffset: vi.fn(), setTrackOffsetMs: vi.fn(), showToast, refreshStatus,
      }),
    );
    act(() => { emitEvent("lyrics_offset_changed", { track_id: "t1", offset_ms: 500 }); });
    mockedRpc.setTrackLyricsOffset.mockResolvedValueOnce({ ok: false });
    await act(async () => { await lyr.current.handleNudgeOffset(250); });
    mockedRpc.setTrackLyricsOffset.mockRejectedValueOnce(new Error("off"));
    await act(async () => { await lyr.current.handleResetOffset(); });
    mockedRpc.setSetting.mockRejectedValueOnce(new Error("rom"));
    await act(async () => { await lyr.current.handleToggleRomanize(); });
    mockedRpc.getLyrics.mockRejectedValueOnce(new Error("lyr"));
    act(() => { lyr.current.handleNextLyricsSource(); lyr.current.handleSelectLyricsSource(2, "LRCLIB"); });
    await flush();
  });

  it("offline sync, travel mode, attachNav, and drilldowns helpers", async () => {
    const showToast = vi.fn();
    const setOfflineDownloads = vi.fn();
    const setTravelModeEnabled = vi.fn();
    const setTravelModeAutoEnabled = vi.fn();
    const setJamSession = vi.fn();
    mockedRpc.getOfflineDownloadsList.mockRejectedValueOnce(new Error("dl"));
    renderHook(() =>
      useModalOfflineSync({
        status: { travel_mode_enabled: true, travel_mode_auto_enabled: false, jam_session: null } as unknown as StatusResponse,
        setOfflineDownloads, setTravelModeEnabled, setTravelModeAutoEnabled, setJamSession, showToast,
      }),
    );
    act(() => {
      emitEvent("travel_mode_changed", { travel_mode_enabled: false, travel_mode_auto_enabled: true });
      emitEvent("low_disk_space", { min_free_gb: 2.5 });
    });

    const pendingRef = { current: { uri: "spotify:playlist:1", name: "P", type: "playlist" as const } as { uri: string; name: string; type: "playlist" | "album" | "episode" | "show" } | null };
    const { result: off } = renderHook(() =>
      useModalOfflineAndTravelHandlers({
        audioBackend: "librespot",
        contentPaneRef: { current: null },
        pendingEngineSwitchDownloadRef: pendingRef,
        setTravelModeEnabled, setTravelModeAutoEnabled,
        setPendingEngineSwitchDownload: vi.fn(),
        loadOfflineDownloads: vi.fn().mockResolvedValue(undefined),
        refreshStatus: vi.fn(),
        showToast,
      }),
    );
    mockedRpc.setTravelMode.mockResolvedValueOnce({ ok: false, error: "tm" });
    await act(async () => { await off.current.handleToggleTravelMode(true); });
    mockedRpc.setTravelMode.mockRejectedValueOnce(new Error("tm"));
    await act(async () => { await off.current.handleExitTravelMode(); });
    mockedRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: false, error: "rm" });
    await act(async () => { await off.current.handleToggleOfflineDownload({ uri: "u", name: "n", type: "playlist", isDownloaded: true }); });
    mockedRpc.toggleOfflineDownload.mockRejectedValueOnce(new Error("rm"));
    await act(async () => { await off.current.handleToggleOfflineDownload({ uri: "u", name: "n", type: "playlist", isDownloaded: true }); });
    await act(async () => { await off.current.handleToggleOfflineDownload({ uri: "u", name: "n", type: "playlist", isDownloaded: false }); });
    mockedRpc.switchAudioBackend.mockResolvedValueOnce({ ok: false, error: "sw" });
    await act(async () => { await off.current.handleConfirmEngineSwitchDownload(); });
    mockedRpc.switchAudioBackend.mockResolvedValueOnce({ ok: true });
    mockedRpc.toggleOfflineDownload.mockResolvedValueOnce({ ok: true, low_disk_space: true, min_free_gb: 3 });
    await act(async () => { await off.current.handleConfirmEngineSwitchDownload(); });
    mockedRpc.switchAudioBackend.mockRejectedValueOnce(new Error("sw"));
    await act(async () => { await off.current.handleConfirmEngineSwitchDownload(); });

    const cancelCtx = {
      grabCancelRef: { current: null },
      jamModalOpenRef: { current: false },
      pendingEngineSwitchDownloadRef: { current: null },
      isCrudModalOpenRef: { current: false },
      actionTrackRef: { current: null },
      actionCollectionRef: { current: null },
      tvModeActiveRef: { current: false },
      navigationHistoryRef: { current: [] },
      activeAlbumRef: { current: null },
      activeArtistRef: { current: null },
      activePlaylistRef: { current: null },
      activeShowRef: { current: null },
      modeRef: { current: "now_playing" as ViewMode },
      searchQueryRef: { current: "" },
      contentPaneRef: { current: null },
      setJamModalOpen: vi.fn(),
      setPendingEngineSwitchDownload: vi.fn(),
      setActionTrack: vi.fn(),
      setActionCollection: vi.fn(),
      setTvLayoutOverride: vi.fn(),
      setMode: vi.fn(),
      setActiveAlbum: vi.fn(),
      setActiveArtist: vi.fn(),
      setActivePlaylist: vi.fn(),
      setActiveShow: vi.fn(),
      setSearchQuery: vi.fn(),
      setSearchResults: vi.fn(),
      setTileSearchMode: vi.fn(),
    } as ModalCancelCtx;
    const grabCommit = vi.fn();
    const { result: attach } = renderHook(() =>
      useModalAttachNav({ current: true }, { current: grabCommit }, cancelCtx),
    );
    const el = document.createElement("div");
    act(() => { attach.current(el); });
    el.dispatchEvent(new Event("vgp_onok", { bubbles: true, cancelable: true }));
    expect(grabCommit).toHaveBeenCalled();
    el.dispatchEvent(new Event("vgp_oncancel", { bubbles: true, cancelable: true }));
    act(() => { attach.current(null); });

    expect(findCollectionPlaylistTarget([], { uri: "spotify:album:1", name: "A", type: "album" })).toBeNull();
    expect(findCollectionPlaylistTarget([], { uri: "spotify:playlist:99", name: "P", type: "playlist" })?.id).toBe("99");
    expect(formatLowDiskMsg("bad")).toContain("3 GB");
    await runPlayTrackRequest("u", "ctx", undefined, 1);
    await runPlayTrackRequest("u", undefined, ["u1", "u2"], 0);
    await runPlayTrackRequest("u", undefined, undefined, undefined);
  });

  it("modalDrilldowns runtimes cover radio, playlist, queue, folder/pin, and playback modes", async () => {
    const { result } = renderHook(() => {
      const core = useModalCoreState();
      const data = useModalDataRuntime(core);
      const actRt = useModalActionsRuntime(core, data);
      return { core, data, actRt };
    });

    await act(async () => {
      await result.current.data.loaders.loadFolders();
      await result.current.data.loaders.loadLikedTracks(true);
      await result.current.data.loaders.loadAlbums();
      await result.current.data.loaders.loadArtists();
      await result.current.data.loaders.loadRecent(true);
      await result.current.data.loaders.loadRecent(false);
      await result.current.data.loaders.loadEpisodes();
      mockedRpc.getQueue.mockResolvedValueOnce({
        ok: true,
        queue: [
          { id: "q1", uid: "u1", uri: "spotify:track:q1", name: "Q1", artist: "A", album: "Al", duration_ms: 1000 } as unknown as QueueItem,
          { id: "q2", uri: "spotify:track:q2", name: "Q2", artist: "A", album: "Al", duration_ms: 1000 },
        ],
      });
      await result.current.data.loaders.loadQueue();
    });

    await act(async () => {
      mockedRpc.startRadio.mockResolvedValueOnce({ ok: false });
      await result.current.actRt.trackActions.handleStartRadio({ id: "t1", uri: "spotify:track:t1", name: "T1" });
      await result.current.actRt.trackActions.handleStartArtistRadio({ id: "a1", name: "Art" } as ArtistItem);
      mockedRpc.startRadio.mockRejectedValueOnce(new Error("r"));
      await result.current.actRt.trackActions.handleStartAlbumRadio({ id: "al1", name: "Alb", uri: "spotify:album:al1" } as AlbumItem);
      await result.current.actRt.trackActions.handleAddToQueue({ id: "t1", uri: "spotify:track:t1", name: "T1" });
      await result.current.actRt.trackActions.handleRemovePlaylistTrack("p1", { id: "t1", uri: "spotify:track:t1", name: "T1" }, 0);
      mockedRpc.removeTrackFromPlaylist.mockRejectedValueOnce(new Error("rm"));
      await result.current.actRt.trackActions.handleRemovePlaylistTrack("p1", { id: "t1", uri: "spotify:track:t1", name: "T1" }, 0);
    });

    await act(async () => {
      await result.current.actRt.folderPin.handleCreateFolder("F1");
      await result.current.actRt.folderPin.handleRenameFolder("f1", "F2");
      await result.current.actRt.folderPin.handleDeleteFolder("f1", "F2");
      await result.current.actRt.folderPin.handleTogglePin({ uri: "spotify:playlist:p2", name: "P2", type: "playlist" });
      await result.current.actRt.folderPin.handleTogglePin({ uri: "spotify:playlist:p1", name: "P1", type: "playlist" });
      await result.current.actRt.playlist.handleCreatePlaylist("PL", "desc");
      await result.current.actRt.playlist.handleCreatePlaylistWithTrack("PL2", "d", "spotify:track:1");
      await result.current.actRt.playlist.handleUpdatePlaylistDetails("p1", "N", "D");
      await result.current.actRt.playlist.handleDeletePlaylist({ id: "p1", name: "P1", uri: "spotify:playlist:p1" } as PlaylistItem);
      await result.current.actRt.playlist.handleReorderPlaylistTrack("p1", 0, 1, [], []);
    });

    await act(async () => {
      mockedRpc.playTracks.mockResolvedValueOnce({ ok: false, error: "pq" });
      await result.current.actRt.queue.handlePlayQueueTrack({ id: "q1", uri: "spotify:track:q1", name: "Q1" }, 0);
      mockedRpc.reorderQueueTrack.mockResolvedValueOnce({ ok: false, error: "rq" });
      await result.current.actRt.queue.handleReorderQueueTrack(0, 1, []);
      mockedRpc.removeQueueTrack.mockResolvedValueOnce({ ok: false, error: "rmq" });
      await result.current.actRt.queue.handleRemoveQueueTrack({ id: "q1", uri: "spotify:track:q1", name: "Q1" }, 0);
      mockedRpc.clearQueue.mockResolvedValueOnce({ ok: false, error: "cl" });
      await result.current.actRt.queue.handleClearQueue();
    });

    await act(async () => {
      mockedRpc.setRepeat.mockResolvedValueOnce({ ok: false, error: "rep" });
      await result.current.actRt.pbModes.handleToggleRepeat();
      mockedRpc.setShuffle.mockRejectedValueOnce(new Error("sh"));
      await result.current.actRt.pbModes.handleSetShuffle(true);
      await result.current.actRt.pbModes.handleToggleLike("t1");
    });
  });

  it("modalChordHandlers and modalOverlays edge branches", async () => {
    vi.useFakeTimers();
    const showPill = vi.fn();
    const handleSeekPlayback = vi.fn();
    const seekCtx: TriggerSeekCtx = {
      status: { duration_ms: 120000, settings: { trigger_seek_seconds: 100 } } as unknown as StatusResponse,
      track: { name: "T", artist: "A", album: "Al", duration_ms: 120000 },
      isSpokenRef: { current: false },
      pendingSeekDeltaSecRef: { current: 0 },
      seekBaseMsRef: { current: 0 },
      currentPositionMsRef: { current: 30000 },
      seekDebounceTimerRef: { current: null },
      clock: { scrubTo: vi.fn() },
      showPill,
      handleSeekPlayback,
    };
    handleTriggerSeek("R2", seekCtx);
    handleTriggerSeek("L2", seekCtx);
    vi.advanceTimersByTime(700);
    expect(handleSeekPlayback).toHaveBeenCalled();

    const pane = document.createElement("div");
    const row = document.createElement("div");
    row.setAttribute("data-deckify-list-item", "true");
    row.setAttribute("data-deckify-label", "Alpha");
    row.setAttribute("data-deckify-focused", "true");
    pane.appendChild(row);
    const jumpCtx: TriggerListJumpCtx = {
      modeRef: { current: "liked" },
      contentPaneRef: { current: pane },
      status: null,
      likedTotal: 100,
      likedTracksLen: 1,
      loadLikedTracks: vi.fn().mockResolvedValue(undefined),
      showPill,
    };
    handleTriggerListJump("R2", jumpCtx);

    const actionCtx: GamepadActionCtx = {
      modeRef: { current: "lyrics" },
      focusedHistoryQueryRef: { current: null },
      focusedTrackRef: { current: null },
      focusedCollectionRef: { current: { uri: "spotify:playlist:1", name: "P", type: "playlist" } },
      track: { id: "t1", uri: "spotify:track:t1", name: "T", artist: "A", album: "Al", duration_ms: 1000 },
      cycleMode: vi.fn(),
      handleNudgeOffset: vi.fn(),
      handleRemoveHistoryQuery: vi.fn(),
      setActionTrack: vi.fn(),
      setActionCollection: vi.fn(),
      handleToggleLike: vi.fn().mockResolvedValue(undefined),
    };
    handleGamepadAction("L1", undefined, actionCtx);
    handleGamepadAction("R1", undefined, actionCtx);
    handleGamepadAction("X", { preventDefault: vi.fn(), stopPropagation: vi.fn() }, actionCtx);
    actionCtx.modeRef.current = "search";
    actionCtx.focusedHistoryQueryRef.current = "rock";
    handleGamepadAction("Y", undefined, actionCtx);
    actionCtx.focusedHistoryQueryRef.current = null;
    actionCtx.modeRef.current = "playlists";
    handleGamepadAction("Y", undefined, actionCtx);

    const stopEv = { preventDefault: vi.fn(), stopPropagation: vi.fn(), stopImmediatePropagation: vi.fn() } as unknown as StoppableEvent;
    const cancelCtx: ModalCancelCtx = {
      grabCancelRef: { current: () => true },
      jamModalOpenRef: { current: false },
      pendingEngineSwitchDownloadRef: { current: null },
      isCrudModalOpenRef: { current: false },
      actionTrackRef: { current: null },
      actionCollectionRef: { current: null },
      tvModeActiveRef: { current: false },
      navigationHistoryRef: { current: [] },
      activeAlbumRef: { current: null },
      activeArtistRef: { current: null },
      activePlaylistRef: { current: null },
      activeShowRef: { current: null },
      modeRef: { current: "search" },
      searchQueryRef: { current: "abc" },
      contentPaneRef: { current: pane },
      setJamModalOpen: vi.fn(),
      setPendingEngineSwitchDownload: vi.fn(),
      setActionTrack: vi.fn(),
      setActionCollection: vi.fn(),
      setTvLayoutOverride: vi.fn(),
      setMode: vi.fn(),
      setActiveAlbum: vi.fn(),
      setActiveArtist: vi.fn(),
      setActivePlaylist: vi.fn(),
      setActiveShow: vi.fn(),
      setSearchQuery: vi.fn(),
      setSearchResults: vi.fn(),
      setTileSearchMode: vi.fn(),
    };
    handleModalCancelEvent(stopEv, cancelCtx);
    cancelCtx.grabCancelRef.current = null;
    handleModalCancelEvent(stopEv, cancelCtx);
    expect(cancelCtx.setSearchQuery).toHaveBeenCalledWith("");

    renderHook(() =>
      useModalTabLoadEffects({
        mode: "queue", tvModeActive: false, isPlaying: true, activeTrackId: "t1",
        loadFolders: vi.fn().mockResolvedValue(undefined),
        loadLikedTracks: vi.fn().mockResolvedValue(undefined),
        loadAlbums: vi.fn().mockResolvedValue(undefined),
        loadArtists: vi.fn().mockResolvedValue(undefined),
        loadRecent: vi.fn().mockResolvedValue(undefined),
        loadEpisodes: vi.fn().mockResolvedValue(undefined),
        loadQueue: vi.fn().mockResolvedValue(undefined),
      }),
    );

    const { rerender } = render(<div>{renderModalPillsOverlay({ pillMsg: "+10s", toastMsg: "Saved", showHints: true })}</div>);
    expect(screen.getByTestId("trigger-indicator-pill")).toBeTruthy();
    rerender(
      renderModalEngineSwitchDialog({
        modalRef: { current: null },
        focusedModalBtn: "stay",
        setFocusedModalBtn: vi.fn(),
        onStay: vi.fn(),
        onConfirm: vi.fn(),
      }),
    );
    expect(screen.getByTestId("engine-switch-download-modal")).toBeTruthy();

    const showToast = vi.fn();
    const { result: tv } = renderHook(() =>
      useModalTvHandlers({
        tvModeActive: false,
        tvModeActiveRef: { current: false },
        tvVisualizerEnabled: true,
        tvVisualizerStyle: "left_bars",
        contentPaneRef: { current: pane },
        focusedIndexRef: { current: 0 },
        setTvLayoutOverride: vi.fn(),
        refreshStatus: vi.fn(),
        showToast,
      }),
    );
    mockedRpc.setSetting.mockRejectedValueOnce(new Error("vis"));
    await act(async () => { await tv.current.handleToggleTvVisualizer(); });
    mockedRpc.setSetting.mockRejectedValueOnce(new Error("sty"));
    await act(async () => { await tv.current.handleCycleTvVisualizerStyle(); });

    const { result: jam } = renderHook(() =>
      useModalJamHandlers({
        audioBackend: "spotify_client",
        setJamSession: vi.fn(),
        setJamModalOpen: vi.fn(),
        setJamLoading: vi.fn(),
        refreshStatus: vi.fn(),
        showToast,
      }),
    );
    mockedRpc.startSpotifyJam.mockRejectedValueOnce(new Error("j"));
    await act(async () => { await jam.current.handleOpenJamModal(); });
    mockedRpc.endSpotifyJam.mockRejectedValueOnce(new Error("e"));
    await act(async () => { await jam.current.handleEndJam(); });
    mockedRpc.switchAudioBackend.mockRejectedValueOnce(new Error("s"));
    await act(async () => { await jam.current.handleSwitchToSpotifyClientAndStartJam(); });
  });
});
