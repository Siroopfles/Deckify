import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { act, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import type { StatusResponse, TrackItem, ViewMode } from "../contracts/types";

const mockEvents = new Map<string, (...args: unknown[]) => void>();
const mockToast = vi.fn();

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../test/deckyUiMock");
  return createDeckyUiMock();
});

vi.mock("@decky/api", () => ({
  toaster: { toast: (...args: unknown[]) => mockToast(...args) },
  callable: () => async () => ({}),
  addEventListener: (name: string, cb: (...args: unknown[]) => void) => {
    mockEvents.set(name, cb);
    return { name, cb };
  },
  removeEventListener: (name: string) => {
    mockEvents.delete(name);
  },
}));

const mockRpc = vi.hoisted(() => ({
  getProfiles: vi.fn(), switchProfile: vi.fn(), notifyActiveSteamUser: vi.fn(), startOAuth: vi.fn(),
  toggleLike: vi.fn(), controlPlayback: vi.fn(), getDevices: vi.fn(), transferPlayback: vi.fn(),
  setVolume: vi.fn(), playTrack: vi.fn(), setPlaybackSpeed: vi.fn(), playAiDj: vi.fn(),
  setSetting: vi.fn(), setTvModeActive: vi.fn(), getFeatureStatuses: vi.fn(), getTrackCanvasUrl: vi.fn(),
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
  backendGetStatus: vi.fn(),
  backendGetDevices: vi.fn(),
  backendGetOfflineOutboxState: vi.fn(),
  backendGetAuthStatus: vi.fn(),
  backendGetPendingClientId: vi.fn(),
  backendSeekPlayback: vi.fn(),
  openExpandedView: vi.fn(),
  runtimeState: { currentRunningAppId: null as number | null, qamOpen: false },
}));

vi.mock("../core/pluginRuntime", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    backendGetStatus: (...args: unknown[]) => mockRuntime.backendGetStatus(...args),
    backendGetDevices: (...args: unknown[]) => mockRuntime.backendGetDevices(...args),
    backendGetOfflineOutboxState: (...args: unknown[]) => mockRuntime.backendGetOfflineOutboxState(...args),
    backendGetAuthStatus: (...args: unknown[]) => mockRuntime.backendGetAuthStatus(...args),
    backendGetPendingClientId: (...args: unknown[]) => mockRuntime.backendGetPendingClientId(...args),
    backendSeekPlayback: (...args: unknown[]) => mockRuntime.backendSeekPlayback(...args),
    openExpandedView: (...args: unknown[]) => mockRuntime.openExpandedView(...args),
    runtimeState: mockRuntime.runtimeState,
  };
});

const mockFeatureState = vi.hoisted(() => ({
  statuses: [
    { feature_id: "soundtrack", label: "Soundtracks", enabled: true, running: true, quarantined: true },
    { feature_id: "stats", label: "Stats", enabled: false, running: false, quarantined: false },
    { feature_id: "eco", label: "Eco", enabled: true, running: true, quarantined: false },
    { feature_id: "spectrum", label: "Spectrum", enabled: true, running: true, quarantined: false },
    { feature_id: "romanize", label: "Romanize", enabled: true, running: true, quarantined: false },
  ],
}));

vi.mock("../shared/hooks/useFeatureStatuses", () => ({
  useFeatureStatuses: () => ({
    featureStatuses: mockFeatureState.statuses as unknown as Parameters<typeof TvSplitView>[0]["featureStatuses"],
    setFeatureStatuses: vi.fn(),
  }),
}));

const mockMovePlaylistToFolder = vi.hoisted(() => vi.fn());
vi.mock("../shared/components/FolderPickerModal", () => ({
  FolderPickerModal: (props: {
    playlistId: string;
    currentFolderId: string | null;
    onClose: () => void;
    onSelectMove: (id: string | null) => void;
    onCreateAndMove: (name: string) => void;
  }) => (
    <div data-testid="mock-folder-picker" data-pid={props.playlistId} data-fid={props.currentFolderId ?? "none"}>
      <button onClick={props.onClose}>FPClose</button>
      <button onClick={() => props.onSelectMove("f2")}>FPMoveF2</button>
      <button onClick={() => props.onSelectMove("f-missing")}>FPMoveMissing</button>
      <button onClick={() => props.onSelectMove(null)}>FPMoveRoot</button>
      <button onClick={() => props.onCreateAndMove("NewFolder")}>FPCreateMove</button>
    </div>
  ),
  movePlaylistToFolder: (...args: unknown[]) => mockMovePlaylistToFolder(...args),
}));

vi.mock("../features/onboarding/OnboardingWizardModal", () => ({
  OnboardingWizardModal: (props: {
    isAuthenticated: boolean;
    initialEngine: string;
    initialDynamicGlow: boolean;
    initialVolume: number;
    initialAudioQuality: string;
    initialAutoDucking: boolean;
    onClose: () => void;
    onCompleted: () => void;
  }) => (
    <div
      data-testid="mock-onboarding"
      data-auth={String(props.isAuthenticated)}
      data-engine={props.initialEngine}
      data-glow={String(props.initialDynamicGlow)}
      data-vol={String(props.initialVolume)}
      data-qual={props.initialAudioQuality}
      data-duck={String(props.initialAutoDucking)}
    >
      <button onClick={props.onClose}>OnbClose</button>
      <button onClick={props.onCompleted}>OnbDone</button>
    </div>
  ),
}));

vi.mock("../shared/components/DeckifyImage", () => ({
  DeckifyImage: () => <div data-testid="deckify-image" />,
}));

vi.mock("../shared/components/SkeletonLoader", () => ({
  SkeletonLyrics: () => <div data-testid="skeleton-lyrics" />,
}));

vi.mock("../shared/hooks/useTrackCanvasUrl", () => ({
  useTrackCanvasUrl: () => null,
}));

vi.mock("../shared/components/JamQrModal", () => ({
  JamQrModal: (props: { shareUri?: string | null; shareLabel?: string | null; onClose?: () => void }) => (
    <div data-testid="mock-jam-qr" data-uri={props.shareUri ?? ""} data-label={props.shareLabel ?? ""}>
      <button onClick={props.onClose}>CloseJam</button>
    </div>
  ),
}));

vi.mock("../shared/components/TrackActionModal", () => ({
  TrackActionModal: (props: {
    actionTrack?: TrackItem;
    onClose: () => void;
    onMoveInQueue?: (t: TrackItem) => void;
    onRemoveFromQueue?: (t: TrackItem) => void;
    onMoveInPlaylist?: (t: TrackItem) => void;
  }) => {
    const tr = props.actionTrack ?? ({ id: "q1", uri: "spotify:track:q1", _rowKey: "rk-1" } as TrackItem);
    return (
      <div data-testid="mock-track-action">
        <button onClick={props.onClose}>TAClose</button>
        <button onClick={() => props.onMoveInQueue?.(tr)}>TAMoveQ</button>
        <button onClick={() => props.onRemoveFromQueue?.(tr)}>TARemQ</button>
        <button onClick={() => props.onMoveInPlaylist?.(tr)}>TAMoveP</button>
      </div>
    );
  },
}));

vi.mock("../features/playback/NowPlayingTab", () => ({
  NowPlayingTab: () => <div data-testid="tab-np" />,
  ProgressScrubBar: () => <div data-testid="mock-scrub" />,
}));
vi.mock("../features/playback/LyricsTab", () => ({ LyricsTab: () => <div data-testid="tab-lyrics" /> }));
vi.mock("../features/library/DiscoveryTab", () => ({
  DiscoveryTab: (p: { onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem | null) => void; onFocusCollection?: (c: unknown) => void; onReauthenticate?: () => void }) => (
    <div data-testid="tab-discovery">
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1", uri: "spotify:track:t1" } as TrackItem)}>DiscAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>DiscFT</button>
      <button onClick={() => p.onFocusCollection?.({ id: "c1", name: "C1", uri: "u1" })}>DiscFC</button>
      <button onClick={() => p.onReauthenticate?.()}>DiscReauth</button>
    </div>
  ),
}));
vi.mock("../features/library/PlaylistsTab", () => ({
  PlaylistsTab: (p: { onClosePlaylist?: () => void; onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem) => void; onFocusCollection?: (c: unknown) => void; onClearPendingPlaylistAction?: () => void }) => (
    <div data-testid="tab-playlists">
      <button onClick={() => p.onClosePlaylist?.()}>PlClose</button>
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>PlAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>PlFT</button>
      <button onClick={() => p.onFocusCollection?.({ id: "c1", name: "C1", uri: "u1" })}>PlFC</button>
      <button onClick={() => p.onClearPendingPlaylistAction?.()}>PlClear</button>
    </div>
  ),
}));
vi.mock("../features/library/LikedSongsTab", () => ({
  LikedSongsTab: (p: { onLoadMore?: () => void; onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem) => void }) => (
    <div data-testid="tab-liked">
      <button onClick={() => p.onLoadMore?.()}>LikedMore</button>
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>LikedAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>LikedFT</button>
    </div>
  ),
}));
vi.mock("../features/library/AlbumsTab", () => ({
  AlbumsTab: (p: { onCloseAlbum?: () => void; onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem) => void; onFocusCollection?: (c: unknown) => void }) => (
    <div data-testid="tab-albums">
      <button onClick={() => p.onCloseAlbum?.()}>AlbClose</button>
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>AlbAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>AlbFT</button>
      <button onClick={() => p.onFocusCollection?.({ id: "a1", name: "A1", uri: "u1" })}>AlbFC</button>
    </div>
  ),
}));
vi.mock("../features/library/ArtistsTab", () => ({
  ArtistsTab: (p: { onCloseArtist?: () => void; onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem) => void }) => (
    <div data-testid="tab-artists">
      <button onClick={() => p.onCloseArtist?.()}>ArtClose</button>
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>ArtAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>ArtFT</button>
    </div>
  ),
}));
vi.mock("../features/library/RecentTab", () => ({
  RecentTab: (p: { onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem) => void }) => (
    <div data-testid="tab-recent">
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>RecAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>RecFT</button>
    </div>
  ),
}));
vi.mock("../features/library/PodcastsTab", () => ({
  PodcastsTab: (p: { onCloseShow?: () => void }) => (
    <div data-testid="tab-episodes">
      <button onClick={() => p.onCloseShow?.()}>EpClose</button>
    </div>
  ),
}));
vi.mock("../features/local/LocalMusicTab", () => ({
  LocalMusicTab: (p: { onOpenSettingsFolders?: () => void }) => (
    <div data-testid="tab-local">
      <button onClick={() => p.onOpenSettingsFolders?.()}>LocFolders</button>
    </div>
  ),
}));
vi.mock("../features/stats/StatsTab", () => ({
  StatsTab: (p: { onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem) => void }) => (
    <div data-testid="tab-stats">
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>StatsAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>StatsFT</button>
    </div>
  ),
}));
vi.mock("../features/library/SearchTab", () => ({
  SearchTab: (p: { onOpenActions?: (t: TrackItem) => void }) => (
    <div data-testid="tab-search">
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>SearchAct</button>
    </div>
  ),
}));
vi.mock("../features/playback/QueueTab", () => ({
  QueueTab: (p: { onOpenActions?: (t: TrackItem) => void; onFocusTrack?: (t: TrackItem) => void }) => (
    <div data-testid="tab-queue">
      <button onClick={() => p.onOpenActions?.({ id: "t1", name: "T1" } as TrackItem)}>QAct</button>
      <button onClick={() => p.onFocusTrack?.({ id: "t1", name: "T1" } as TrackItem)}>QFT</button>
    </div>
  ),
}));
vi.mock("../features/playback/DevicesTab", () => ({ DevicesTab: () => <div data-testid="tab-devices" /> }));
vi.mock("../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: () => <div data-testid="tab-soundtracks" /> }));
vi.mock("../features/settings/SettingsTab", () => ({
  SettingsTab: (p: { onLaunchOnboarding?: () => void }) => (
    <div data-testid="tab-engine">
      <button onClick={() => p.onLaunchOnboarding?.()}>LaunchOnb</button>
    </div>
  ),
}));

import { renderDeckifyModalBundle, useModalFeatureModes } from "./modal/modalTabRenderer";
import { QamProgressLeaf, QuickAccessMenu } from "./qam/QuickAccessMenu";
import { TvSplitView } from "./tv/TvSplitView";
import { getLastSettingsCategory } from "../features/settings/settingsRegistry";

function makeBundle(overrides: Record<string, unknown> = {}) {
  const showToast = vi.fn();
  const loadFolders = vi.fn().mockResolvedValue(undefined);
  const loadLikedTracks = vi.fn();
  const setFolderPickerCollection = vi.fn();
  const setShowOnboarding = vi.fn();
  const setActionTrack = vi.fn();
  const setMode = vi.fn();
  const refreshStatus = vi.fn();
  const handleRemoveQueueTrack = vi.fn().mockResolvedValue(undefined);
  const queueGrabTriggerRef = { current: vi.fn() };
  const playlistGrabTriggerRef = { current: vi.fn() };

  const bundle = {
    closeModal: vi.fn(),
    core: {
      mode: "now_playing" as ViewMode, setMode,
      playback: {
        status: {
          running: true, authenticated: true, is_playing: true, volume: 65,
          settings: { audio_backend: "spotify_client", accent_theme: "spotify", audio_quality: "lossless", auto_ducking: false, show_controller_hints: true },
        } as unknown as StatusResponse,
        currentPositionMs: 12000, clock: null, fsmState: "playing", reason: null, refreshStatus,
      },
      drill: {
        activePlaylist: { id: "p1", uri: "spotify:playlist:p1", name: "MyList", is_editable: false },
        playlistTracks: [], setActivePlaylist: vi.fn(), setPlaylistTracks: vi.fn(),
        activeAlbum: null, albumTracks: [], setActiveAlbum: vi.fn(),
        activeArtist: null, artistTopTracks: [], artistAlbums: [], setActiveArtist: vi.fn(),
        actionTrack: null, setActionTrack, actionCollection: null, setActionCollection: vi.fn(),
        folderPickerCollection: null, setFolderPickerCollection,
        showAddToPlaylistModal: false, setShowAddToPlaylistModal: vi.fn(), setPlaylistPickerOpen: vi.fn(),
      },
      lib: {
        folders: [{ id: "f1", name: "One", playlist_ids: ["p1"] }, { id: "f2", name: "Two", playlist_ids: [] }],
        allUserPlaylists: [], likedTracks: [], likedTotal: 0, savedAlbums: [], followedArtists: [],
        recentlyPlayed: [], savedEpisodes: [], savedShows: [],
        queueTracks: [{ id: "q1", uri: "spotify:track:q1", name: "Q1", _rowKey: "rk-1" }],
        loadingContent: false, mixingBusy: false, setQueueTracks: vi.fn(),
      },
      lyr: {
        syncedLyrics: [], plainLyrics: null, plainRomanizedLines: null, lyricsSource: "lrclib",
        lyricsCached: true, trackOffsetMs: 0, loadingLyrics: false, currentLineIndex: -1, activeLineRef: { current: null },
      },
      ui: {
        travelModeEnabled: false, travelModeAutoEnabled: true, offlineDownloads: {},
        jamSession: null, jamModalOpen: false, setJamModalOpen: vi.fn(), jamLoading: false,
        pendingEngineSwitchDownload: null, setPendingEngineSwitchDownload: vi.fn(),
        travelPillFocused: false, setTravelPillFocused: vi.fn(), tvModeActive: false,
        engineSwitchModalRef: { current: null },
        activeShow: null, setActiveShow: vi.fn(), showEpisodes: [], loadingShowEpisodes: false,
        artistAllTracks: [], artistAllTracksHasMore: false, loadingAllTracks: false,
        searchQuery: "", setSearchQuery: vi.fn(), searchFilter: "all", setSearchFilter: vi.fn(),
        searchResults: {}, setSearchResults: vi.fn(), tileSearchMode: false, setTileSearchMode: vi.fn(),
        searchHistory: [], isGrabbing: false, setIsGrabbing: vi.fn(), setIsCrudModalOpen: vi.fn(),
        showOnboarding: false, setShowOnboarding,
        pendingEditPlaylist: null, setPendingEditPlaylist: vi.fn(),
        pendingDeletePlaylist: null, setPendingDeletePlaylist: vi.fn(),
        focusedIndexRef: { current: 0 }, grabCancelRef: { current: null }, grabCommitRef: { current: null },
        queueGrabTriggerRef, playlistGrabTriggerRef, toastMsg: null, pillMsg: null,
      },
      refs: { focusedTrackRef: { current: null as TrackItem | null }, focusedCollectionRef: { current: null as unknown }, contentPaneRef: { current: null } },
    },
    data: {
      audioBackend: "spotify_client",
      track: { id: "t1", uri: "spotify:track:t1", name: "Song", artist: "Artist" },
      toast: { showToast }, loaders: { loadFolders, loadLikedTracks },
      colOpen: { handleOpenPlaylist: vi.fn(), handleOpenAlbum: vi.fn(), handleSetPlaybackSpeed: vi.fn(), handlePlayAiDj: vi.fn() },
      artOpen: { handleOpenArtist: vi.fn(), handleLoadMoreArtistTracks: vi.fn(), handleOpenShow: vi.fn() },
      offline: { handleExitTravelMode: vi.fn(), handleToggleOfflineDownload: vi.fn(), handleToggleTravelMode: vi.fn(), handleConfirmEngineSwitchDownload: vi.fn() },
      offlineSync: { loadOfflineDownloads: vi.fn() },
      jam: { handleOpenJamModal: vi.fn(), handleEndJam: vi.fn(), handleSwitchToSpotifyClientAndStartJam: vi.fn() },
      search: { handleUpdateSearchHistory: vi.fn(), handleFocusHistoryPill: vi.fn() },
    },
    lyrTv: {
      trackName: "Song", artistName: "Artist", romanizeEnabled: false, romanizeDisplayStyle: "dual",
      tvVisualizerEnabled: false, tvVisualizerStyle: "bars", tvBurnInGuardEnabled: true,
      lyrics: { handleNextLyricsSource: vi.fn(), handleSelectLyricsSource: vi.fn(), handleNudgeOffset: vi.fn(), handleResetOffset: vi.fn(), handleToggleRomanize: vi.fn() },
      tv: { handleEnterTvMode: vi.fn(), handleExitTvMode: vi.fn(), handleToggleTvMode: vi.fn(), handleToggleTvVisualizer: vi.fn(), handleCycleTvVisualizerStyle: vi.fn() },
    },
    act: {
      pb: { handlePlayPause: vi.fn(), handleNext: vi.fn(), handlePrev: vi.fn(), handleSeekDelta: vi.fn(), handleVolumeDelta: vi.fn(), handleSeekPlayback: vi.fn(), handlePlayTrack: vi.fn(), handleTvControl: vi.fn(), handleSwitchToDeck: vi.fn(), switchingToDeck: false },
      pbModes: { handleToggleRepeat: vi.fn(), handleToggleLike: vi.fn(), handleSetShuffle: vi.fn() },
      queue: { handlePlayQueueTrack: vi.fn(), handleReorderQueueTrack: vi.fn(), handleRemoveQueueTrack, handleClearQueue: vi.fn() },
      handleToggleMix: vi.fn(), pinnedUris: new Set<string>(), pinnedPlaylists: [],
      folderPin: { handleTogglePin: vi.fn(), handleCreateFolder: vi.fn(), handleRenameFolder: vi.fn(), handleDeleteFolder: vi.fn() },
      playlist: { handleCreatePlaylist: vi.fn(), handleUpdatePlaylistDetails: vi.fn(), handleDeletePlaylist: vi.fn(), handleReorderPlaylistTrack: vi.fn(), handleCreatePlaylistWithTrack: vi.fn() },
      trackActions: { handleRemovePlaylistTrack: vi.fn(), handleStartAlbumRadio: vi.fn(), handleStartArtistRadio: vi.fn(), handleAddToQueue: vi.fn(), handleAddTrackToPlaylist: vi.fn(), handleStartRadio: vi.fn(), handleRemoveTrackFromActivePlaylist: vi.fn() },
    },
    navRt: {
      t: (k: string, vars?: Record<string, string>) => (vars?.folder ? `${k}:${vars.folder}` : k),
      accent: { rgb: "29, 185, 84", hex: "#1DB954" },
      animationsSuspended: false,
      attachNav: vi.fn(),
      featureStatuses: [
        { feature_id: "soundtrack", label: "Soundtracks", enabled: true, running: true, quarantined: false },
        { feature_id: "stats", label: "Stats", enabled: true, running: true, quarantined: false },
      ],
      setFeatureStatuses: vi.fn(),
      focusedModalBtn: 0,
      setFocusedModalBtn: vi.fn(),
      nav: { handleSelectMode: vi.fn(), handleFocusTrack: vi.fn() },
    },
  };

  const merged = Object.assign(bundle, overrides);
  return {
    bundle: merged as unknown as Parameters<typeof renderDeckifyModalBundle>[0],
    spies: { showToast, loadFolders, loadLikedTracks, setFolderPickerCollection, setShowOnboarding, setActionTrack, setMode, refreshStatus, handleRemoveQueueTrack, queueGrabTriggerRef, playlistGrabTriggerRef },
  };
}

describe("modalTabRenderer R6 gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockMovePlaylistToFolder.mockResolvedValue({ ok: true });
  });

  it("renders all modal tab branches and invokes inline callbacks", () => {
    const tabExpectations: Array<[ViewMode, string, string[]]> = [
      ["discovery", "tab-discovery", ["DiscAct", "DiscFT", "DiscFC", "DiscReauth"]],
      ["playlists", "tab-playlists", ["PlClose", "PlAct", "PlFT", "PlFC", "PlClear"]],
      ["liked", "tab-liked", ["LikedMore", "LikedAct", "LikedFT"]],
      ["albums", "tab-albums", ["AlbClose", "AlbAct", "AlbFT", "AlbFC"]],
      ["artists", "tab-artists", ["ArtClose", "ArtAct", "ArtFT"]],
      ["recent", "tab-recent", ["RecAct", "RecFT"]],
      ["episodes", "tab-episodes", ["EpClose"]],
      ["local", "tab-local", ["LocFolders"]],
      ["stats", "tab-stats", ["StatsAct", "StatsFT"]],
      ["search", "tab-search", ["SearchAct"]],
      ["queue", "tab-queue", ["QAct", "QFT"]],
      ["devices", "tab-devices", []],
      ["soundtracks", "tab-soundtracks", []],
      ["engine", "tab-engine", ["LaunchOnb"]],
    ];

    for (const [mode, testId, btns] of tabExpectations) {
      const { bundle, spies } = makeBundle();
      bundle.core.mode = mode;
      const { unmount } = render(<>{renderDeckifyModalBundle(bundle)}</>);
      expect(screen.getByTestId(testId)).toBeTruthy();
      for (const b of btns) fireEvent.click(screen.getByText(b));
      if (mode === "local") {
        expect(getLastSettingsCategory()).toBe("general");
        expect(spies.setMode).toHaveBeenCalledWith("engine");
      }
      if (mode === "engine") {
        expect(spies.setShowOnboarding).toHaveBeenCalledWith(true);
      }
      unmount();
    }
  });

  it("handles folder picker overlay move success, root move, create move, and failure", async () => {
    const { bundle, spies } = makeBundle();
    bundle.core.drill.folderPickerCollection = { id: "", uri: "spotify:playlist:p1", name: "MyList", type: "playlist" };
    render(<>{renderDeckifyModalBundle(bundle)}</>);
    expect(screen.getByTestId("mock-folder-picker").getAttribute("data-pid")).toBe("p1");
    expect(screen.getByTestId("mock-folder-picker").getAttribute("data-fid")).toBe("f1");

    fireEvent.click(screen.getByText("FPMoveF2"));
    await waitFor(() => expect(spies.showToast).toHaveBeenCalledWith("folderPicker.movedToast:Two"));

    fireEvent.click(screen.getByText("FPMoveMissing"));
    await waitFor(() => expect(spies.showToast).toHaveBeenCalledWith("folderPicker.movedToast:f-missing"));

    fireEvent.click(screen.getByText("FPMoveRoot"));
    await waitFor(() => expect(spies.showToast).toHaveBeenCalledWith("folderPicker.movedToast:folderPicker.rootNoFolder"));

    fireEvent.click(screen.getByText("FPCreateMove"));
    await waitFor(() => expect(spies.showToast).toHaveBeenCalledWith("folderPicker.movedToast:NewFolder"));

    mockMovePlaylistToFolder.mockResolvedValueOnce({ ok: false, error: "Move err" });
    fireEvent.click(screen.getByText("FPMoveF2"));
    await waitFor(() => expect(spies.showToast).toHaveBeenCalledWith("Move err"));

    fireEvent.click(screen.getByText("FPClose"));
    expect(spies.setFolderPickerCollection).toHaveBeenCalledWith(null);
  });

  it("renders onboarding, track action, jam QR, and tv split overlays", () => {
    const { bundle, spies } = makeBundle();
    bundle.core.ui.showOnboarding = true;
    bundle.core.ui.jamModalOpen = true;
    bundle.core.ui.tvModeActive = true;
    bundle.core.drill.actionTrack = { id: "q1", uri: "spotify:track:q1", name: "Q1", _rowKey: "rk-1" } as TrackItem;
    bundle.core.ui.pendingEngineSwitchDownload = { uri: "spotify:album:a1", name: "Alb", type: "album" };

    render(<>{renderDeckifyModalBundle(bundle)}</>);
    const onb = screen.getByTestId("mock-onboarding");
    expect(onb.getAttribute("data-engine")).toBe("spotify_client");
    expect(onb.getAttribute("data-glow")).toBe("false");
    expect(onb.getAttribute("data-vol")).toBe("65");
    expect(onb.getAttribute("data-qual")).toBe("lossless");
    expect(onb.getAttribute("data-duck")).toBe("false");

    fireEvent.click(screen.getByText("OnbDone"));
    expect(spies.refreshStatus).toHaveBeenCalled();
    fireEvent.click(screen.getByText("OnbClose"));
    expect(spies.setShowOnboarding).toHaveBeenCalledWith(false);

    fireEvent.click(screen.getByText("TAMoveQ"));
    expect(spies.queueGrabTriggerRef.current).toHaveBeenCalled();
    fireEvent.click(screen.getByText("TARemQ"));
    expect(spies.handleRemoveQueueTrack).toHaveBeenCalled();
    fireEvent.click(screen.getByText("TAMoveP"));
    expect(spies.playlistGrabTriggerRef.current).toHaveBeenCalled();
    fireEvent.click(screen.getByText("TAClose"));
    expect(spies.setActionTrack).toHaveBeenCalledWith(null);

    const jam = screen.getByTestId("mock-jam-qr");
    expect(jam.getAttribute("data-uri")).toBe("spotify:track:t1");
    expect(jam.getAttribute("data-label")).toBe("Song — Artist");
  });

  it("useModalFeatureModes filters unavailable modes and resets mode to now_playing", () => {
    const setMode = vi.fn();
    const availRef = { current: { list: [] as ViewMode[] } };
    const { result } = renderHook(() => useModalFeatureModes("stats", setMode, availRef));
    expect(result.current.availableModes).not.toContain("stats");
    expect(result.current.availableModes).not.toContain("soundtracks");
    expect(setMode).toHaveBeenCalledWith("now_playing");
  });
});

describe("QuickAccessMenu R6 gap coverage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockEvents.clear();
    mockRuntime.backendGetStatus.mockResolvedValue({
      ok: true,
      seq: 1,
      boot_id: "b1",
      running: true,
      authenticated: true,
      needs_reauth: false,
      is_playing: false,
      volume: 50,
      settings: { audio_backend: "librespot", tv_mini_hud_mode: "on" },
    });
    mockRuntime.backendGetDevices.mockResolvedValue({
      ok: true,
      local_device_name: "Deck-A",
      devices: [{ id: "d1", name: "Deck-A", is_active: true, type: "Computer", volume_percent: 50 }],
    });
    mockRuntime.backendGetOfflineOutboxState.mockResolvedValue({ pending_count: 1, failed_count: 0 });
    mockRuntime.backendGetAuthStatus.mockResolvedValue({ authenticated: true, needs_reauth: false });
    mockRuntime.backendGetPendingClientId.mockResolvedValue({ pending: false });
    mockRpc.getProfiles.mockResolvedValue({ ok: true, profiles: [], active_profile_id: "" });
    mockRpc.notifyActiveSteamUser.mockResolvedValue({ ok: true, switched: false });
  });

  afterEach(() => {
    delete (window as unknown as Record<string, unknown>).SteamClient;
  });

  it("renders QamProgressLeaf for dj_interlude, empty duration, and podcast controls", () => {
    const onSeekCommit = vi.fn().mockResolvedValue(undefined);
    const onCycleSpeed = vi.fn();
    const { rerender, container } = render(
      <QamProgressLeaf
        serverPositionMs={5000}
        isPlaying={false}
        durationMs={0}
        trackId="t1"
        mediaType="dj_interlude"
        isPodcast={false}
        playbackSpeed={1}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
      />,
    );
    expect(screen.getByText("DJ X")).toBeTruthy();

    rerender(
      <QamProgressLeaf
        serverPositionMs={0}
        isPlaying={false}
        durationMs={0}
        trackId="t1"
        mediaType="track"
        isPodcast={false}
        playbackSpeed={1}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
      />,
    );
    expect(container.innerHTML).toBe("");

    rerender(
      <QamProgressLeaf
        serverPositionMs={30000}
        isPlaying={true}
        durationMs={120000}
        trackId="ep1"
        mediaType="episode"
        isPodcast={true}
        playbackSpeed={1.5}
        onSeekCommit={onSeekCommit}
        onCycleSpeed={onCycleSpeed}
      />,
    );
    expect(screen.getByText("0:30 / 2:00")).toBeTruthy();
  });

  it("renders single-profile Add Account button and handles Steam user switch + quarantine banner", async () => {
    mockRpc.getProfiles.mockResolvedValue({
      ok: true,
      profiles: [{ profile_id: "p1", display_name: "Alice" }],
      active_profile_id: "p1",
    });
    mockRpc.startOAuth.mockResolvedValue({ ok: true });
    (window as unknown as { SteamClient: unknown }).SteamClient = {
      User: { CurrentUser: { strSteamID: "76561198012345678" } },
    };
    mockRpc.notifyActiveSteamUser.mockResolvedValueOnce({ ok: true, switched: true, profile_name: "Alice" });

    render(<QuickAccessMenu />);
    const addBtn = await screen.findByTestId("qam-add-account-btn");
    fireEvent.click(addBtn);
    await waitFor(() => expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "add_account"));

    const qBtn = screen.getByTestId("qam-quarantine-action-btn");
    fireEvent.click(qBtn);
    expect(mockRuntime.openExpandedView).toHaveBeenCalled();
    expect(screen.getByText("Playback Idle")).toBeTruthy();
    expect(screen.getByTestId("qam-eco44-quick-actions")).toBeTruthy();
  });

  it("switches multi-profile dropdown across success, failure, and add_account", async () => {
    mockRpc.getProfiles.mockResolvedValueOnce({
      ok: true,
      profiles: [
        { profile_id: "p1", display_name: "Alice" },
        { profile_id: "p2", nickname: "Bob" },
      ],
      active_profile_id: "p1",
    });
    mockRpc.switchProfile.mockResolvedValueOnce({ ok: true }).mockResolvedValueOnce({ ok: false });

    render(<QuickAccessMenu />);
    const dd = await screen.findByTestId("qam-profile-dropdown");
    const select = dd.querySelector("select") as HTMLSelectElement;
    fireEvent.change(select, { target: { value: "p2" } });
    await waitFor(() => expect(mockRpc.switchProfile).toHaveBeenCalledWith("p2"));

    mockRpc.switchProfile.mockRejectedValueOnce(new Error("boom"));
    fireEvent.change(select, { target: { value: "p1" } });
    await waitFor(() => expect(mockRpc.switchProfile).toHaveBeenCalledWith("p1"));

    fireEvent.change(select, { target: { value: "__add_account__" } });
    await waitFor(() => expect(mockRpc.startOAuth).toHaveBeenCalledWith("qr", "add_account"));

    const cb = mockEvents.get("profiles_changed");
    act(() => {
      cb?.({ profiles: [{ profile_id: "p1", display_name: "Alice" }], active_profile_id: "p1" });
    });
    expect(await screen.findByTestId("qam-add-account-btn")).toBeTruthy();
  });
});

describe("TvSplitView R6 gap coverage", () => {
  const baseProps = {
    status: {
      is_playing: true,
      track_meta: { track_id: "t1", name: "Track 1", artist: "Artist 1", duration_ms: 180000 },
      settings: { canvas_enabled: true },
    } as unknown as StatusResponse,
    currentPositionMs: 2000,
    queueTracks: Array.from({ length: 6 }, (_, i) => ({
      id: `q${i}`,
      uri: `spotify:track:q${i}`,
      name: `Queue ${i}`,
      artist: "Art",
      duration_ms: 100000,
    })) as TrackItem[],
    syncedLyrics: [],
    currentLineIndex: 0,
    romanizeEnabled: true,
    romanizeDisplayStyle: "dual" as const,
    visualizerEnabled: true,
    visualizerStyle: "bottom_strip" as const,
    burnInGuardEnabled: true,
    onControl: vi.fn(),
    onToggleLike: vi.fn(),
    onSeek: vi.fn(),
    onPlayQueueItem: vi.fn(),
    onToggleRomanize: vi.fn(),
    onToggleVisualizer: vi.fn(),
    onCycleVisualizerStyle: vi.fn(),
    onOpenJamModal: vi.fn(),
    onExitTvMode: vi.fn(),
    featureStatuses: mockFeatureState.statuses as unknown as Parameters<typeof TvSplitView>[0]["featureStatuses"],
  };

  it("renders karaoke words, romanized dual text, translation, and handles Escape exit", () => {
    const onExit = vi.fn();
    render(
      <TvSplitView
        {...baseProps}
        onExitTvMode={onExit}
        klyricRaw="[1000,2000](1000,1000)Hel(2000,1000)lo"
        tlyricRaw="[00:01.00]Bonjour"
        translationEnabled={true}
        canvasUrl="https://canvaz.scdn.co/upload/video.mp4"
      />,
    );
    expect(screen.getAllByTestId("tv-klyric-word").length).toBeGreaterThan(0);
    expect(screen.getByTestId("tv-tlyric-line").textContent).toBe("Bonjour");

    fireEvent.keyDown(screen.getByTestId("tv-split-view"), { key: "Escape" });
    expect(onExit).toHaveBeenCalledTimes(1);
    fireEvent.keyDown(screen.getByTestId("tv-split-view"), { key: "Backspace" });
    expect(onExit).toHaveBeenCalledTimes(2);
  });

  it("renders plain lyrics with romanized lines, loading skeleton, and hides lyrics region when empty", () => {
    const { rerender } = render(
      <TvSplitView
        {...baseProps}
        loadingLyrics={true}
      />,
    );
    expect(screen.getByTestId("skeleton-lyrics")).toBeTruthy();

    rerender(
      <TvSplitView
        {...baseProps}
        plainLyrics={"Line one\nLine two"}
        plainRomanizedLines={["Rom one", null]}
        romanizeDisplayStyle="romanized_only"
      />,
    );
    expect(screen.getByText("Rom one")).toBeTruthy();
    expect(screen.getByText("Line two")).toBeTruthy();

    rerender(<TvSplitView {...baseProps} loadingLyrics={false} plainLyrics={null} syncedLyrics={[]} />);
    expect(screen.queryByTestId("tv-lyrics-pane")).toBeNull();
  });

  it("uses clockController to compute active line index and renders inline karaoke + dual romanized", () => {
    const clock = {
      positionMs: 2500,
      subscribe: () => () => undefined,
    };
    render(
      <TvSplitView
        {...baseProps}
        clockController={clock}
        trackOffsetMs={0}
        translationEnabled={true}
        syncedLyrics={[
          { time_ms: 1000, text: "First", romanized: "F-rom", translation: "F-tr" } as unknown as { time_ms: number; text: string },
          { time_ms: 2000, text: "Second", romanized: "S-rom", words: [{ start_ms: 2000, duration_ms: 1000, text: "Sec" }] } as unknown as { time_ms: number; text: string },
        ]}
      />,
    );
    expect(screen.getByTestId("tv-romanized-line").textContent).toBe("S-rom");
    expect(screen.getByTestId("tv-tlyric-line").textContent).toBe("F-tr");
  });
});
