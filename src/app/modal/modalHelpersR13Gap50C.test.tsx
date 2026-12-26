import { describe, it, expect, vi, beforeEach } from "vitest";
import { act, fireEvent, render, renderHook, screen } from "@testing-library/react";
import type {
  FeatureStatus,
  FolderItem,
  PinnedPlaylistItem,
  PlaylistItem,
  StatusResponse,
  TrackItem,
  TrackMeta,
  ViewMode,
} from "../../contracts/types";

vi.mock("@decky/ui", async () => {
  const { createDeckyUiMock } = await import("../../test/deckyUiMock");
  return createDeckyUiMock();
});

const mockToast = vi.hoisted(() => vi.fn());
vi.mock("@decky/api", () => ({
  toaster: { toast: mockToast },
  callable: () => async () => ({}),
  addEventListener: () => ({}),
  removeEventListener: () => undefined,
}));

const mockRpc = vi.hoisted(() => ({
  getStatus: vi.fn(),
  getFeatureStatuses: vi.fn(),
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

const mockMovePlaylistToFolder = vi.hoisted(() => vi.fn());

vi.mock("../../shared/components/FolderPickerModal", () => ({
  movePlaylistToFolder: (...args: unknown[]) => mockMovePlaylistToFolder(...args),
  FolderPickerModal: (props: {
    onClose: () => void;
    onSelectMove: (id: string | null) => Promise<void> | void;
    onCreateAndMove: (name: string) => Promise<void> | void;
  }) => (
    <div data-testid="mock-folder-picker">
      <button type="button" data-testid="fp-close" onClick={props.onClose} />
      <button type="button" data-testid="fp-move-existing" onClick={() => void props.onSelectMove("f1")} />
      <button type="button" data-testid="fp-move-root" onClick={() => void props.onSelectMove(null)} />
      <button type="button" data-testid="fp-create-move" onClick={() => void props.onCreateAndMove("NewFolder")} />
    </div>
  ),
}));

vi.mock("../../shared/components/CollectionActionModal", () => ({
  CollectionActionModal: () => <div data-testid="mock-collection-action-modal" />,
}));

vi.mock("../../shared/components/TrackActionModal", () => ({
  TrackActionModal: (props: {
    actionTrack: TrackItem | null;
    onClose: () => void;
    onOpenAddToPlaylist: () => void;
    onCloseAddToPlaylist: () => void;
    onMoveInQueue: (t: TrackItem) => void;
    onRemoveFromQueue: (t: TrackItem) => void;
    onMoveInPlaylist: (t: TrackItem) => void;
  }) => (
    <div data-testid="mock-track-action-modal" data-has-track={String(Boolean(props.actionTrack))}>
      <button type="button" data-testid="tam-close" onClick={props.onClose} />
      <button type="button" data-testid="tam-open-add" onClick={props.onOpenAddToPlaylist} />
      <button type="button" data-testid="tam-close-add" onClick={props.onCloseAddToPlaylist} />
      <button type="button" data-testid="tam-move-queue" onClick={() => props.actionTrack && props.onMoveInQueue(props.actionTrack)} />
      <button type="button" data-testid="tam-rm-queue" onClick={() => props.actionTrack && props.onRemoveFromQueue(props.actionTrack)} />
      <button type="button" data-testid="tam-move-pl" onClick={() => props.actionTrack && props.onMoveInPlaylist(props.actionTrack)} />
    </div>
  ),
}));

vi.mock("../../shared/components/JamQrModal", () => ({
  JamQrModal: (props: { onClose: () => void }) => (
    <div data-testid="mock-jam-qr-modal">
      <button type="button" data-testid="jam-close" onClick={props.onClose} />
    </div>
  ),
}));

vi.mock("../../features/onboarding/OnboardingWizardModal", () => ({
  OnboardingWizardModal: (props: { onClose: () => void; onCompleted: () => void }) => (
    <div data-testid="mock-onboarding-modal">
      <button type="button" data-testid="ob-close" onClick={props.onClose} />
      <button type="button" data-testid="ob-done" onClick={props.onCompleted} />
    </div>
  ),
}));

vi.mock("../tv/TvSplitView", () => ({
  TvSplitView: (props: { activeTab: string }) => <div data-testid="mock-tv-split" data-tab={props.activeTab} />,
}));

vi.mock("../../shared/components/Sidebar", () => ({
  Sidebar: (props: { mode: string }) => <div data-testid="mock-sidebar" data-mode={props.mode} />,
}));

vi.mock("../../features/playback/NowPlayingTab", () => ({ NowPlayingTab: () => <div data-testid="tab-now-playing" /> }));
vi.mock("../../features/playback/LyricsTab", () => ({ LyricsTab: () => <div data-testid="tab-lyrics" /> }));
vi.mock("../../features/library/DiscoveryTab", () => ({
  DiscoveryTab: (props: {
    onOpenActions: (t: TrackItem | null) => void;
    onFocusTrack: (t: TrackItem | null) => void;
    onFocusCollection: (c: PinnedPlaylistItem | null) => void;
    onReauthenticate: () => void;
  }) => (
    <div data-testid="tab-discovery">
      <button type="button" data-testid="disc-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="disc-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="disc-focus-t-null" onClick={() => props.onFocusTrack(null)} />
      <button type="button" data-testid="disc-focus-c" onClick={() => props.onFocusCollection({ type: "playlist", name: "P1", uri: "spotify:playlist:p1" })} />
      <button type="button" data-testid="disc-focus-c-null" onClick={() => props.onFocusCollection(null)} />
      <button type="button" data-testid="disc-reauth" onClick={props.onReauthenticate} />
    </div>
  ),
}));
vi.mock("../../features/library/PlaylistsTab", () => ({
  PlaylistsTab: (props: {
    onClosePlaylist: () => void;
    onOpenActions: (t: TrackItem | null) => void;
    onFocusTrack: (t: TrackItem | null) => void;
    onFocusCollection: (c: PinnedPlaylistItem | null) => void;
    onClearPendingPlaylistAction: () => void;
  }) => (
    <div data-testid="tab-playlists">
      <button type="button" data-testid="pl-close" onClick={props.onClosePlaylist} />
      <button type="button" data-testid="pl-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="pl-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="pl-focus-c" onClick={() => props.onFocusCollection({ type: "playlist", name: "P1", uri: "spotify:playlist:p1" })} />
      <button type="button" data-testid="pl-focus-c-null" onClick={() => props.onFocusCollection(null)} />
      <button type="button" data-testid="pl-clear-pending" onClick={props.onClearPendingPlaylistAction} />
    </div>
  ),
}));
vi.mock("../../features/library/LikedSongsTab", () => ({
  LikedSongsTab: (props: { onLoadMore: () => void; onOpenActions: (t: TrackItem | null) => void; onFocusTrack: (t: TrackItem | null) => void }) => (
    <div data-testid="tab-liked">
      <button type="button" data-testid="liked-more" onClick={props.onLoadMore} />
      <button type="button" data-testid="liked-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="liked-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
    </div>
  ),
}));
vi.mock("../../features/library/AlbumsTab", () => ({
  AlbumsTab: (props: {
    onCloseAlbum: () => void;
    onOpenActions: (t: TrackItem | null) => void;
    onFocusTrack: (t: TrackItem | null) => void;
    onFocusCollection: (c: PinnedPlaylistItem | null) => void;
  }) => (
    <div data-testid="tab-albums">
      <button type="button" data-testid="alb-close" onClick={props.onCloseAlbum} />
      <button type="button" data-testid="alb-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="alb-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="alb-focus-c" onClick={() => props.onFocusCollection({ type: "album", name: "A1", uri: "spotify:album:a1" })} />
      <button type="button" data-testid="alb-focus-c-null" onClick={() => props.onFocusCollection(null)} />
    </div>
  ),
}));
vi.mock("../../features/library/ArtistsTab", () => ({
  ArtistsTab: (props: { onCloseArtist: () => void; onOpenActions: (t: TrackItem | null) => void; onFocusTrack: (t: TrackItem | null) => void }) => (
    <div data-testid="tab-artists">
      <button type="button" data-testid="art-close" onClick={props.onCloseArtist} />
      <button type="button" data-testid="art-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="art-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
    </div>
  ),
}));
vi.mock("../../features/library/RecentTab", () => ({
  RecentTab: (props: { onOpenActions: (t: TrackItem | null) => void; onFocusTrack: (t: TrackItem | null) => void }) => (
    <div data-testid="tab-recent">
      <button type="button" data-testid="rec-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="rec-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
    </div>
  ),
}));
vi.mock("../../features/library/PodcastsTab", () => ({
  PodcastsTab: (props: { onCloseShow: () => void }) => (
    <div data-testid="tab-episodes">
      <button type="button" data-testid="ep-close" onClick={props.onCloseShow} />
    </div>
  ),
}));
vi.mock("../../features/local/LocalMusicTab", () => ({
  LocalMusicTab: (props: { onOpenSettingsFolders: () => void }) => (
    <div data-testid="tab-local">
      <button type="button" data-testid="local-folders" onClick={props.onOpenSettingsFolders} />
    </div>
  ),
}));
vi.mock("../../features/stats/StatsTab", () => ({
  StatsTab: (props: { onOpenActions: (t: TrackItem | null) => void; onFocusTrack: (t: TrackItem | null) => void }) => (
    <div data-testid="tab-stats">
      <button type="button" data-testid="stats-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="stats-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
    </div>
  ),
}));
vi.mock("../../features/library/SearchTab", () => ({
  SearchTab: (props: { onOpenActions: (t: TrackItem | null) => void }) => (
    <div data-testid="tab-search">
      <button type="button" data-testid="search-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
    </div>
  ),
}));
vi.mock("../../features/playback/QueueTab", () => ({
  QueueTab: (props: { onOpenActions: (t: TrackItem | null) => void; onFocusTrack: (t: TrackItem | null) => void }) => (
    <div data-testid="tab-queue">
      <button type="button" data-testid="queue-actions" onClick={() => props.onOpenActions({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
      <button type="button" data-testid="queue-focus-t" onClick={() => props.onFocusTrack({ id: "t1", uri: "spotify:track:t1", name: "T1" })} />
    </div>
  ),
}));
vi.mock("../../features/playback/DevicesTab", () => ({ DevicesTab: () => <div data-testid="tab-devices" /> }));
vi.mock("../../features/soundtracks/SoundtracksTab", () => ({ SoundtracksTab: () => <div data-testid="tab-soundtracks" /> }));
vi.mock("../../features/settings/SettingsTab", () => ({
  SettingsTab: (props: { onLaunchOnboarding: () => void }) => (
    <div data-testid="tab-engine">
      <button type="button" data-testid="eng-onboarding" onClick={props.onLaunchOnboarding} />
    </div>
  ),
}));

import { computeLegendItems, type useModalNavRuntime } from "./modalChordHandlers";
import {
  renderDeckifyModalBundle,
  useModalCoreState,
  useModalDrilldownState,
  useModalFeatureModes,
  useModalUiState,
} from "./modalTabRenderer";
import type { useModalActionsRuntime, useModalDataRuntime, useModalLyricsTvRuntime } from "./modalDrilldowns";

const tIdentity = ((key: string) => key) as unknown as Parameters<typeof computeLegendItems>[2];

type BundleOverrides = {
  mode?: ViewMode;
  tvModeActive?: boolean;
  jamModalOpen?: boolean;
  showOnboarding?: boolean;
  pendingEngineSwitchDownload?: unknown;
  actionTrack?: TrackItem | null;
  folderPickerCollection?: PinnedPlaylistItem | null;
  featureStatuses?: FeatureStatus[];
};

function makeBundle(overrides: BundleOverrides = {}) {
  const {
    mode = "now_playing",
    tvModeActive = false,
    jamModalOpen = false,
    showOnboarding = false,
    pendingEngineSwitchDownload = null,
    actionTrack = null,
    folderPickerCollection = null,
    featureStatuses = [
      { feature_id: "stats", enabled: true, running: true, quarantined: false },
      { feature_id: "soundtrack", enabled: true, running: true, quarantined: false },
    ],
  } = overrides;
  const status = {
    authenticated: true,
    is_playing: true,
    volume: 65,
    stats_tracking_enabled: true,
    active_game_app_id: "1234",
    settings: { show_controller_hints: true, accent_theme: "spotify", audio_quality: "320", auto_ducking: true, eq_preset: "flat", ducking_proportional_pct: 50 },
  } as unknown as StatusResponse;

  const core = {
    mode,
    setMode: vi.fn(),
    playback: { status, currentPositionMs: 1000, fsmState: "playing", reason: null, refreshStatus: vi.fn(), clock: { scrubTo: vi.fn() } },
    availableModesRef: { current: { list: ["now_playing", "playlists", "devices"] } },
    drill: {
      activePlaylist: { id: "pl1", name: "PL1", uri: "spotify:playlist:pl1", is_editable: true } as PlaylistItem,
      setActivePlaylist: vi.fn(),
      playlistTracks: [],
      setPlaylistTracks: vi.fn(),
      activeAlbum: null,
      setActiveAlbum: vi.fn(),
      albumTracks: [],
      activeArtist: null,
      setActiveArtist: vi.fn(),
      artistTopTracks: [],
      artistAlbums: [],
      actionTrack,
      setActionTrack: vi.fn(),
      actionCollection: null,
      setActionCollection: vi.fn(),
      folderPickerCollection,
      setFolderPickerCollection: vi.fn(),
      showAddToPlaylistModal: false,
      setShowAddToPlaylistModal: vi.fn(),
      setPlaylistPickerOpen: vi.fn(),
    },
    lib: {
      folders: [{ id: "f1", name: "Chill", playlist_ids: ["pl1"] } as FolderItem],
      allUserPlaylists: [{ id: "pl1", name: "PL1", uri: "spotify:playlist:pl1" } as PlaylistItem],
      likedTracks: [],
      likedTotal: 0,
      savedAlbums: [],
      followedArtists: [],
      recentlyPlayed: [],
      savedShows: [],
      savedEpisodes: [],
      queueTracks: [{ id: "q1", uri: "spotify:track:q1", name: "Q1", _rowKey: "rk-q1" } as TrackItem],
      setQueueTracks: vi.fn(),
      loadingContent: false,
      mixingBusy: false,
    },
    lyr: { lyricsSource: "lrclib", lyricsCached: false, loadingLyrics: false, syncedLyrics: [], plainLyrics: null, plainRomanizedLines: null, currentLineIndex: -1, activeLineRef: { current: null }, trackOffsetMs: 0 },
    ui: {
      travelModeEnabled: false,
      travelModeAutoEnabled: true,
      travelPillFocused: false,
      setTravelPillFocused: vi.fn(),
      offlineDownloads: {},
      jamSession: null,
      jamModalOpen,
      setJamModalOpen: vi.fn(),
      jamLoading: false,
      pendingEngineSwitchDownload,
      setPendingEngineSwitchDownload: vi.fn(),
      engineSwitchModalRef: { current: null },
      tvModeActive,
      isGrabbing: false,
      setIsGrabbing: vi.fn(),
      setIsCrudModalOpen: vi.fn(),
      pendingEditPlaylist: null,
      pendingDeletePlaylist: null,
      setPendingEditPlaylist: vi.fn(),
      setPendingDeletePlaylist: vi.fn(),
      showOnboarding,
      setShowOnboarding: vi.fn(),
      pillMsg: null,
      toastMsg: null,
      focusedIndexRef: { current: 0 },
      playlistGrabTriggerRef: { current: vi.fn() },
      queueGrabTriggerRef: { current: vi.fn() },
      grabCancelRef: { current: null },
      grabCommitRef: { current: null },
      activeShow: null,
      setActiveShow: vi.fn(),
      showEpisodes: [],
      loadingShowEpisodes: false,
      artistAllTracks: [],
      artistAllTracksHasMore: false,
      loadingAllTracks: false,
      searchQuery: "",
      setSearchQuery: vi.fn(),
      searchFilter: "all",
      setSearchFilter: vi.fn(),
      searchResults: {},
      setSearchResults: vi.fn(),
      tileSearchMode: false,
      setTileSearchMode: vi.fn(),
      searchHistory: [],
    },
    refs: { contentPaneRef: { current: null }, focusedTrackRef: { current: null }, focusedCollectionRef: { current: null } },
  } as unknown as ReturnType<typeof useModalCoreState>;

  const data = {
    track: { name: "Track", artist: "Artist", id: "t1", uri: "spotify:track:t1", artwork_url: "data:image/png;base64,abc" } as TrackMeta,
    audioBackend: "librespot",
    toast: { showToast: vi.fn(), showPill: vi.fn() },
    loaders: { loadFolders: vi.fn().mockResolvedValue(undefined), loadLikedTracks: vi.fn().mockResolvedValue(undefined) },
    colOpen: { handleOpenPlaylist: vi.fn(), handleOpenAlbum: vi.fn(), handleSetPlaybackSpeed: vi.fn(), handlePlayAiDj: vi.fn() },
    artOpen: { handleOpenArtist: vi.fn(), handleOpenShow: vi.fn(), handleLoadMoreArtistTracks: vi.fn() },
    jam: { handleOpenJamModal: vi.fn(), handleEndJam: vi.fn(), handleSwitchToSpotifyClientAndStartJam: vi.fn() },
    offline: { handleToggleTravelMode: vi.fn(), handleExitTravelMode: vi.fn(), handleToggleOfflineDownload: vi.fn(), handleConfirmEngineSwitchDownload: vi.fn() },
    offlineSync: { loadOfflineDownloads: vi.fn() },
    search: { handleUpdateSearchHistory: vi.fn(), handleFocusHistoryPill: vi.fn() },
  } as unknown as ReturnType<typeof useModalDataRuntime>;

  const lyrTv = {
    trackName: "Track",
    artistName: "Artist",
    romanizeEnabled: false,
    romanizeDisplayStyle: "dual",
    tvVisualizerEnabled: true,
    tvVisualizerStyle: "left_bars",
    tvBurnInGuardEnabled: false,
    lyrics: { handleNextLyricsSource: vi.fn(), handleSelectLyricsSource: vi.fn(), handleNudgeOffset: vi.fn(), handleResetOffset: vi.fn(), handleToggleRomanize: vi.fn() },
    tv: { handleEnterTvMode: vi.fn(), handleExitTvMode: vi.fn(), handleToggleTvMode: vi.fn(), handleToggleTvVisualizer: vi.fn(), handleCycleTvVisualizerStyle: vi.fn() },
  } as unknown as ReturnType<typeof useModalLyricsTvRuntime>;

  const actRt = {
    pinnedUris: new Set<string>(["spotify:playlist:pl1"]),
    pinnedPlaylists: [{ type: "playlist", name: "PL1", uri: "spotify:playlist:pl1" }],
    handleToggleMix: vi.fn(),
    pb: { handlePlayPause: vi.fn(), handleNext: vi.fn(), handlePrev: vi.fn(), handleSeekDelta: vi.fn(), handleVolumeDelta: vi.fn(), handleSeekPlayback: vi.fn(), handlePlayTrack: vi.fn(), handleTvControl: vi.fn(), handleSwitchToDeck: vi.fn(), switchingToDeck: false },
    pbModes: { handleToggleRepeat: vi.fn(), handleToggleLike: vi.fn(), handleSetShuffle: vi.fn() },
    queue: { handlePlayQueueTrack: vi.fn(), handleReorderQueueTrack: vi.fn(), handleRemoveQueueTrack: vi.fn(), handleClearQueue: vi.fn() },
    playlist: { handleCreatePlaylist: vi.fn(), handleUpdatePlaylistDetails: vi.fn(), handleDeletePlaylist: vi.fn(), handleReorderPlaylistTrack: vi.fn(), handleCreatePlaylistWithTrack: vi.fn() },
    folderPin: { handleTogglePin: vi.fn(), handleCreateFolder: vi.fn(), handleRenameFolder: vi.fn(), handleDeleteFolder: vi.fn() },
    trackActions: { handleAddToQueue: vi.fn(), handleAddTrackToPlaylist: vi.fn(), handleStartRadio: vi.fn(), handleRemovePlaylistTrack: vi.fn(), handleRemoveTrackFromActivePlaylist: vi.fn(), handleStartAlbumRadio: vi.fn(), handleStartArtistRadio: vi.fn() },
  } as unknown as ReturnType<typeof useModalActionsRuntime>;

  const navRt = {
    t: tIdentity,
    accent: { hex: "#1DB954", rgb: "29, 185, 84" },
    animationsSuspended: false,
    featureStatuses,
    setFeatureStatuses: vi.fn(),
    focusedModalBtn: null,
    setFocusedModalBtn: vi.fn(),
    attachNav: vi.fn(),
    nav: { handleSelectMode: vi.fn(), handleFocusTrack: vi.fn(), cycleMode: vi.fn() },
  } as unknown as ReturnType<typeof useModalNavRuntime>;

  return { closeModal: vi.fn(), core, data, lyrTv, act: actRt, navRt };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockMovePlaylistToFolder.mockResolvedValue({ ok: true });
  mockRpc.getFeatureStatuses.mockResolvedValue({ features: [] });
  mockRpc.getStatus.mockResolvedValue({ authenticated: true, is_playing: false });
});

describe("modalTabRenderer (R13C)", () => {
  it("useModalUiState, useModalDrilldownState, useModalCoreState, and useModalFeatureModes", () => {
    const status = { authenticated: false, settings: { onboarding_completed: false } } as unknown as StatusResponse;
    const { result: uiRes } = renderHook(() => useModalUiState(status));
    expect(uiRes.current.showOnboarding).toBe(true);

    const { result: drillRes } = renderHook(() => useModalDrilldownState());
    act(() => {
      drillRes.current.setActivePlaylist({ id: "p1", name: "PL" } as PlaylistItem);
    });
    expect(drillRes.current.activePlaylist?.id).toBe("p1");

    const { result: coreRes } = renderHook(() => useModalCoreState());
    act(() => {
      coreRes.current.lyr.setSyncedLyrics([
        { time_ms: 0, text: "line 0" },
        { time_ms: 5000, text: "line 1" },
      ]);
    });
    expect(coreRes.current.lyr.currentLineIndex).toBe(0);

    const setMode = vi.fn();
    const availableModesRef = { current: { list: [] as ViewMode[] } };
    const { rerender } = renderHook(
      ({ mode }: { mode: ViewMode }) => useModalFeatureModes(mode, setMode, availableModesRef),
      { initialProps: { mode: "stats" as ViewMode } },
    );
    expect(availableModesRef.current.list.length).toBeGreaterThan(0);
    rerender({ mode: "soundtracks" });
  });

  const exerciseTabCallbacks = (mode: ViewMode, b: ReturnType<typeof makeBundle>) => {
    const simpleClicks: Partial<Record<ViewMode, string[]>> = {
      liked: ["liked-more", "liked-actions", "liked-focus-t"],
      artists: ["art-close", "art-actions", "art-focus-t"],
      recent: ["rec-actions", "rec-focus-t"],
      episodes: ["ep-close"],
      local: ["local-folders"],
      stats: ["stats-actions", "stats-focus-t"],
      search: ["search-actions"],
      queue: ["queue-actions", "queue-focus-t"],
      engine: ["eng-onboarding"],
    };
    const list = simpleClicks[mode];
    if (list) {
      for (const id of list) fireEvent.click(screen.getByTestId(id));
      return;
    }
    if (mode === "discovery") {
      fireEvent.click(screen.getByTestId("disc-actions"));
      fireEvent.click(screen.getByTestId("disc-focus-c"));
      expect(b.core.refs.focusedCollectionRef.current?.uri).toBe("spotify:playlist:p1");
      fireEvent.click(screen.getByTestId("disc-focus-t"));
      expect(b.core.refs.focusedTrackRef.current?.id).toBe("t1");
      expect(b.core.refs.focusedCollectionRef.current).toBeNull();
      fireEvent.click(screen.getByTestId("disc-focus-t-null"));
      expect(b.core.refs.focusedTrackRef.current).toBeNull();
      fireEvent.click(screen.getByTestId("disc-focus-c"));
      fireEvent.click(screen.getByTestId("disc-focus-c-null"));
      expect(b.core.refs.focusedCollectionRef.current).toBeNull();
      fireEvent.click(screen.getByTestId("disc-reauth"));
    } else if (mode === "playlists") {
      fireEvent.click(screen.getByTestId("pl-close"));
      fireEvent.click(screen.getByTestId("pl-actions"));
      fireEvent.click(screen.getByTestId("pl-focus-t"));
      fireEvent.click(screen.getByTestId("pl-focus-c"));
      expect(b.core.refs.focusedTrackRef.current).toBeNull();
      expect(b.core.refs.focusedCollectionRef.current?.uri).toBe("spotify:playlist:p1");
      fireEvent.click(screen.getByTestId("pl-focus-c-null"));
      expect(b.core.refs.focusedCollectionRef.current).toBeNull();
      fireEvent.click(screen.getByTestId("pl-clear-pending"));
    } else if (mode === "albums") {
      fireEvent.click(screen.getByTestId("alb-close"));
      fireEvent.click(screen.getByTestId("alb-actions"));
      fireEvent.click(screen.getByTestId("alb-focus-t"));
      fireEvent.click(screen.getByTestId("alb-focus-c"));
      expect(b.core.refs.focusedTrackRef.current).toBeNull();
      expect(b.core.refs.focusedCollectionRef.current?.uri).toBe("spotify:album:a1");
      fireEvent.click(screen.getByTestId("alb-focus-c-null"));
      expect(b.core.refs.focusedCollectionRef.current).toBeNull();
    }
  };

  it("renderDeckifyModalBundle renders TV split view and all tabs + overlays with callbacks", async () => {
    const tvBundle = makeBundle({ mode: "now_playing", tvModeActive: true, jamModalOpen: true });
    const { unmount: unmountTv } = render(<>{renderDeckifyModalBundle(tvBundle)}</>);
    expect(screen.getByTestId("mock-tv-split")).toBeTruthy();
    expect(screen.getByTestId("mock-jam-qr-modal")).toBeTruthy();
    fireEvent.click(screen.getByTestId("jam-close"));
    expect(tvBundle.core.ui.setJamModalOpen).toHaveBeenCalledWith(false);
    unmountTv();

    const modes: ViewMode[] = [
      "now_playing", "lyrics", "discovery", "playlists", "liked", "albums", "artists",
      "recent", "episodes", "local", "stats", "search", "queue", "devices", "soundtracks", "engine",
    ];
    for (const mode of modes) {
      const b = makeBundle({ mode });
      const { unmount } = render(<>{renderDeckifyModalBundle(b)}</>);
      expect(screen.getByTestId(`tab-${mode.replace("_", "-")}`)).toBeTruthy();
      exerciseTabCallbacks(mode, b);
      unmount();
    }

    const ob = makeBundle({
      mode: "playlists",
      actionTrack: { id: "q1", uri: "spotify:track:q1", name: "Q1", _rowKey: "rk-q1" } as TrackItem,
      folderPickerCollection: { type: "playlist", name: "PL1", uri: "spotify:playlist:pl1" },
      showOnboarding: true,
      pendingEngineSwitchDownload: { uri: "spotify:playlist:pl1", name: "PL1", type: "playlist" },
    });
    render(<>{renderDeckifyModalBundle(ob)}</>);
    fireEvent.click(screen.getByTestId("tam-close"));
    fireEvent.click(screen.getByTestId("tam-open-add"));
    fireEvent.click(screen.getByTestId("tam-close-add"));
    fireEvent.click(screen.getByTestId("tam-move-queue"));
    fireEvent.click(screen.getByTestId("tam-rm-queue"));
    fireEvent.click(screen.getByTestId("tam-move-pl"));
    fireEvent.click(screen.getByTestId("ob-close"));
    fireEvent.click(screen.getByTestId("ob-done"));
    fireEvent.click(screen.getByTestId("engine-switch-stay-btn"));
    fireEvent.click(screen.getByTestId("engine-switch-download-btn"));

    await act(async () => {
      fireEvent.click(screen.getByTestId("fp-move-existing"));
      fireEvent.click(screen.getByTestId("fp-move-root"));
      fireEvent.click(screen.getByTestId("fp-create-move"));
      mockMovePlaylistToFolder.mockResolvedValueOnce({ ok: false, error: "Oops" });
      fireEvent.click(screen.getByTestId("fp-move-existing"));
      await Promise.resolve();
    });
    fireEvent.click(screen.getByTestId("fp-close"));
    expect(ob.act.queue.handleRemoveQueueTrack).toHaveBeenCalled();
    expect(ob.data.offline.handleConfirmEngineSwitchDownload).toHaveBeenCalled();
    expect(ob.core.ui.setShowOnboarding).toHaveBeenCalledWith(false);
    expect(ob.core.playback.refreshStatus).toHaveBeenCalled();
  });

  it("wires travel mode header pill onToggleTravel to handleToggleTravelMode", () => {
    const b = makeBundle({ mode: "now_playing" });
    b.core.ui.travelModeEnabled = true;
    render(<>{renderDeckifyModalBundle(b)}</>);
    fireEvent.click(screen.getByTestId("travel-mode-header-pill"));
    expect(b.data.offline.handleToggleTravelMode).toHaveBeenCalledWith(false, true);
  });
});
